/* ========== app.js · 主逻辑 ========== */
(function (global) {
  const $ = s => document.querySelector(s);
  const Store = global.Store, Geo = global.Geo, Rewards = global.Rewards, MapView = global.MapView, Art = global.Art, PixelIcons = global.PixelIcons;

  let mapInited = false;
  let nearest = null;        // 当前最近打卡点 {point, dist, inRange, ...}
  let pointFilter = 'all', pointSearch = '', networkBusy = false;
  // 首页地图模式：'reality' 现实地图 / 'otherworld' 异世界地图（同一张 Leaflet 地图，仅换底图与叠加层）。
  let mapMode = 'reality', battleTick = 0, battleBossId = '', battlePointId = '', battleResultText = '';
  let npcModalPointId = '', npcModalNpcId = '';
  const Background = global.BackgroundTracking;
  const isDemo = () => new URLSearchParams(location.search).has('demo');

  /* ---------- 初始化 ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    initTabs();
    initMapArea();
    bindButtons();
    global.Community.init();
    Background.subscribe(renderBackground);
    Background.init({ onLocation: onWatch });
    document.addEventListener('visibilitychange', () => {
      updateMotion();
      if (document.visibilityState === 'visible' && Geo.isFresh() && !Geo.loc.simulating) maybeDiscover(Geo.loc);
    });
    global.addEventListener('storechange', reloadState);
    // 高德引擎异步就绪后，重新把当前现实地图的点位 / 我的位置搬到高德容器。
    global.addEventListener('mapamapready', () => {
      syncMapPoints();
      if (Geo.loc.lat != null) MapView.setMe(Geo.loc);
      refreshNearest();
    });
    renderAll();
    updateMotion();
    const s = Store.state;
    if (s.pointsDB.length) {
      ensureMap();
      syncMapPoints();
    }
    applyMapModeUi();
    renderAmapSettings();
    if (mapMode === 'otherworld') syncOtherworldNpcs();
    // ?demo=1 免授权演示:自动模拟定位到默认位置(便于演示/自动化截图)
    if (new URLSearchParams(location.search).has('demo')) {
      setTimeout(startDemoMode, 300);
    }
  });

  // 无定位时地图的初始视野（不再内置任何城市地标目录）
  function defaultCenter() {
    if (Geo.loc.lat != null) return { lat: Geo.loc.lat, lng: Geo.loc.lng };
    const n = Store.state.nearbyCenter;
    if (n && Number.isFinite(n.lat) && Number.isFinite(n.lng)) return { lat: n.lat, lng: n.lng };
    return { lat: 39.9042, lng: 116.4074 };
  }

  // 演示模式:无定位权限也能完整体验(模拟定位 + 自动联网拉取附近地点)
  async function startDemoMode() {
    ensureMap();
    $('#perm-card').classList.add('hidden');
    const s = Store.state;
    let spot = mapPoints()[0] || s.pointsDB[0] || null;
    if (spot) {
      syncMapPoints();
      const visible = mapPoints();
      if (visible.length) MapView.fitPoints(visible.slice(0, 12));
    } else {
      const c = defaultCenter();
      spot = { lat: c.lat, lng: c.lng };
      MapView.focus(spot, 15);
    }
    Geo.setSimulated(spot.lat, spot.lng);
    ensureOtherworldWorld(spot);
    syncMapPoints();
    MapView.setSim(spot);
    MapView.focus(spot, 16);
    $('#btn-simulate').classList.add('on');
    $('#me-sim').innerHTML = '开启 ' + PixelIcons.img('flag', { size: 14, alt: '' });
    setStatus('演示模式:已自动定位,正在联网拉取附近地点…', 'wait');
    if ($('#view-points').classList.contains('active')) renderPointsList();
    refreshNearest();
    maybeDiscover(Geo.loc);
  }

  function initTabs() {
    document.querySelectorAll('.tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const v = btn.dataset.view;
        document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.view').forEach(sec => sec.classList.remove('active'));
        $('#view-' + v).classList.add('active');
        updateMotion();
        if (v === 'map') setTimeout(() => MapView.resize(), 60);
        if (v === 'rewards') renderRewards();
        if (v === 'points') renderPointsList();
        if (v === 'social') global.Community.renderFeed(true);
      });
    });
  }

  function initMapArea() {
    $('#view-map').classList.add('active');
    setTimeout(() => {
      if (typeof L === 'undefined') { $('#map-status-text').textContent = '地图库加载失败(需联网),但可正常签到'; return; }
      if (!mapInited) {
        const center = defaultCenter();
        const m = MapView.init(center, 15);
        mapInited = !!m;
        syncMapPoints();
        const visible = mapPoints();
        if (visible.length) MapView.fitPoints(visible);
      } else MapView.resize();
    }, 40);
  }

  // 现实地图 / 异世界地图各自只展示自己的打卡点：现实地点库归现实地图，异世界打卡点归异世界地图。
  function mapPoints() {
    const s = Store.state;
    const stored = (Array.isArray(s.pointsDB) ? s.pointsDB : []).filter(p => mapMode === 'otherworld'
      ? p && p.world === 'otherworld' : p && p.world !== 'otherworld');
    if (mapMode === 'otherworld') return stored;
    // 现实地图 = pointsDB（自建 / 已打卡留档）+ 内存里的高德 nearby（不落盘）。
    const near = global.POI && Array.isArray(global.POI.nearby) ? global.POI.nearby : [];
    if (!near.length) return stored;
    const seen = new Set(stored.map(p => p.id));
    return stored.concat(near.filter(p => p && p.id && !seen.has(p.id)));
  }
  function syncMapPoints() {
    if (!mapInited) return;
    MapView.clearPoints();
    mapPoints().forEach(p => MapView.upsertPoint(p));
  }
  // 定位 / 联网刷新之后确保异世界打卡点已生成；返回是否发生变化。
  function ensureOtherworldWorld(center) {
    if (!center || !Number.isFinite(center.lat) || !Number.isFinite(center.lng)) return false;
    if (!Rewards || typeof Rewards.ensureOtherworldPoints !== 'function') return false;
    try {
      const before = (Rewards.otherworldPoints ? Rewards.otherworldPoints() : []).map(p => p.id + '@' + p.lat + ',' + p.lng + ':' + p.name).join('|');
      Rewards.ensureOtherworldPoints(center);
      const after = (Rewards.otherworldPoints ? Rewards.otherworldPoints() : []).map(p => p.id + '@' + p.lat + ',' + p.lng + ':' + p.name).join('|');
      return before !== after;
    } catch (_) { return false; }
  }
  function pointIconKey(p) {
    if (p && p.world === 'otherworld' && Rewards && typeof Rewards.otherworldPinIcon === 'function') return Rewards.otherworldPinIcon(p.cat);
    const meta = Store.CAT[p.cat] || Store.CAT['打卡'];
    return meta.icon;
  }
  function pointCatLabel(p) {
    if (p && p.world === 'otherworld' && Rewards && typeof Rewards.otherworldCatName === 'function') return Rewards.otherworldCatName(p.cat);
    return p ? p.cat : '';
  }
  // 高德 POI 详情字段：评分 / 营业时间 / 商圈（探索列表展示）。
  function pointDetailText(p) {
    const bits = [];
    if (p && Number(p.rating) > 0) bits.push('评分 ' + Number(p.rating));
    if (p && p.openHours) bits.push('营业 ' + p.openHours);
    if (p && p.area) bits.push(p.area);
    return bits.join(' · ');
  }

  function ensureMap() {
    if (typeof L === 'undefined') return false;
    if (!mapInited) {
      const center = defaultCenter();
      const m = MapView.init(center, 15);
      mapInited = !!m;
    }
    return mapInited;
  }

  // 路线信息条：高德路线 3 种出行方式（步行默认 / 骑行 / 驾车），切换才发 1 次请求。
  let routeTarget = null, routeMode = 'walking';

  function routeSourceLabel(info) {
    const src = String(info && info.source || '');
    const labels = (global.MapView && global.MapView.ROUTE_LABELS) || {};
    // 高德：amap-<mode>；旧版免 key 地图：osrm-<mode>（都要带上出行方式，否则总显示「步行」）。
    if (src.indexOf('amap-') === 0 || src.indexOf('osrm-') === 0) return labels[src.slice(5)] || '步行';
    return '';
  }
  function renderRouteChips() {
    const wrap = $('#route-mode-chips'); if (!wrap) return;
    wrap.querySelectorAll('[data-route-mode]').forEach(b => b.classList.toggle('active', b.dataset.routeMode === routeMode));
  }
  function updateRouteChip(info) {
    if (!info) return;
    const mins = Math.max(1, Math.round(info.durationSec / 60));
    const label = routeSourceLabel(info);
    const isAmap = String(info.source || '').indexOf('amap-') === 0;
    const via = label ? (isAmap ? '高德' + label + '路线' : 'OSM ' + label + '路线') : (info.pending ? '直线方向参考 · 正在联网规划' : '直线方向参考 · 不代表可通行道路');
    const duration = label ? label + '约 ' + mins + ' 分钟' : '直线估时约 ' + mins + ' 分钟';
    $('#route-chip-text').textContent = `${Geo.fmtDistance(info.distance)} · ${duration} · ${via}`;
    $('#route-chip').classList.remove('hidden');
    renderRouteChips();
  }
  // 切换到地图并画出“我的位置 → 目标点”的动画路径
  async function navigateToPoint(p) {
    if (!Geo.loc || Geo.loc.lat == null) { toast('先开启定位，再导航'); return; }
    document.querySelector('.tab[data-view="map"]').click();
    ensureMap();
    MapView.resize();
    MapView.upsertPoint(p);
    routeTarget = p; routeMode = 'walking';
    routeStops = [];
    renderRouteStops();
    renderRouteChips();
    const info = await MapView.showRoute(Geo.loc, p, updateRouteChip, routeMode);
    if (!info) return;
    updateRouteChip(info);
    if (p.custom) MapView.openPoint(p.id);
  }
  function changeRouteMode(mode) {
    if (!MapView.ROUTE_MODES || MapView.ROUTE_MODES.indexOf(mode) < 0) return;
    if (mode === routeMode) return;
    routeMode = mode;
    renderRouteChips();
    if (routeStops.length >= 2) { planRouteFromPlanner(); return; }
    if (routeTarget && Geo.loc && Geo.loc.lat != null) {
      MapView.showRoute(Geo.loc, routeTarget, updateRouteChip, routeMode).then(info => { if (info) updateRouteChip(info); });
    }
  }

  /* ---------- 自定义路线规划（起点 → 途经点 → 终点；现实 / 异世界两张图都可用） ---------- */
  let routeStops = [];
  function routePlannerPointOptions() {
    const sel = $('#route-planner-point'); if (!sel) return;
    const cur = sel.value;
    const pts = mapPoints();
    sel.innerHTML = '<option value="">选择地点…</option>' + pts.map(p => {
      const d = Geo.distanceMeters(Geo.loc, p);
      const dist = Number.isFinite(d) ? ' · ' + Geo.fmtDistance(d) : '';
      return `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}${dist}</option>`;
    }).join('');
    if (cur) sel.value = cur;
  }
  function renderRouteStops() {
    const ol = $('#route-planner-stops'); if (!ol) return;
    ol.innerHTML = routeStops.length ? routeStops.map((s, i) =>
      `<li class="route-stop"><span>${i + 1}. ${escapeHtml(s.name)}</span><button class="text-button" data-route-stop-remove="${i}" aria-label="移除第 ${i + 1} 站">移除</button></li>`).join('')
      : '<li class="route-stop muted">还没有站点</li>';
  }
  function openRoutePlanner(show) {
    const el = $('#route-planner'); if (!el) return;
    const next = typeof show === 'boolean' ? show : el.hidden;
    el.hidden = !next;
    if (next) { routePlannerPointOptions(); renderRouteStops(); toggleMapOptions(false); }
  }
  function addRouteStopFromSelect() {
    const sel = $('#route-planner-point'); if (!sel || !sel.value) return toast('先选一个地点');
    const p = mapPoints().find(x => x.id === sel.value); if (!p) return toast('地点已更新，请重新选择');
    routeStops.push({ id: p.id, name: p.name, lat: p.lat, lng: p.lng });
    renderRouteStops();
  }
  function addMyLocationStop() {
    if (!Geo.loc || Geo.loc.lat == null) return toast('先开启定位');
    routeStops.push({ name: '我的位置', lat: Geo.loc.lat, lng: Geo.loc.lng });
    renderRouteStops();
  }
  function clearRouteStops() { routeStops = []; renderRouteStops(); }
  async function planRouteFromPlanner() {
    if (routeStops.length < 2) return toast('至少选 2 个站点（起点 → 终点）');
    routeTarget = null;
    const info = await MapView.showRoutePath(routeStops, updateRouteChip, routeMode);
    if (info) updateRouteChip(info);
    else toast('路线规划失败');
  }

  /* ---------- 按钮绑定 ---------- */
  function bindButtons() {
    $('#btn-locate').addEventListener('click', requestLocation);
    const panelNav = $('#btn-panel-nav');
    if (panelNav) panelNav.addEventListener('click', () => { if (nearest && nearest.point) navigateToPoint(nearest.point); });
    const npcNav = $('#btn-npc-nav');
    if (npcNav) npcNav.addEventListener('click', () => {
      const point = Store.state.pointsDB.find(p => p.id === npcModalPointId);
      if (!point) return toast('NPC 所在打卡点已更新');
      const overlay = $('#npc-modal'); if (overlay) overlay.hidden = true;
      navigateToPoint(point);
    });
    $('#btn-recenter').addEventListener('click', () => {
      if (Geo.loc.lat == null) return toast('尚未获取定位');
      MapView.focus(Geo.loc);
    });
    $('#btn-simulate').addEventListener('click', toggleSimulate);
    const routePlanBtn = $('#btn-route-plan');
    if (routePlanBtn) routePlanBtn.addEventListener('click', () => openRoutePlanner());
    const routePlannerEl = $('#route-planner');
    if (routePlannerEl) routePlannerEl.addEventListener('click', e => {
      if (e.target.closest('#route-planner-close')) return openRoutePlanner(false);
      if (e.target.closest('#route-planner-add')) return addRouteStopFromSelect();
      if (e.target.closest('#route-planner-mypos')) return addMyLocationStop();
      if (e.target.closest('#route-planner-clear')) return clearRouteStops();
      if (e.target.closest('#route-planner-go')) return planRouteFromPlanner();
      const rm = e.target.closest('[data-route-stop-remove]');
      if (rm) { routeStops.splice(Number(rm.dataset.routeStopRemove), 1); renderRouteStops(); }
    });
    $('#btn-addpoint').addEventListener('click', addPointHere);
    $('#btn-checkin').addEventListener('click', () => doCheckin());
    document.addEventListener('click', e => {
      const mp = $('#map-options');
      if (mp && !mp.hidden && !e.target.closest('#map-options') && !e.target.closest('#btn-map-options')) toggleMapOptions(false);
      if (e.target.closest('#route-clear')) { MapView.clearRoute(); $('#route-chip').classList.add('hidden'); return; }
      const nav = e.target.closest('[data-navigate]');
      if (nav) {
        const target = Store.state.pointsDB.find(p => p.id === nav.dataset.navigate) ||
          (Store.state.social.savedPoints && Store.state.social.savedPoints[nav.dataset.navigate]) ||
          ((global.POI && global.POI.nearby) || []).find(p => p.id === nav.dataset.navigate);
        if (target) navigateToPoint(target); else toast('打卡点已更新，请重新选择');
        return;
      }
      const button = e.target.closest('[data-edit-point]');
      if (!button) return;
      const point = Store.state.pointsDB.find(p => p.id === button.dataset.editPoint && p.custom);
      if (point) global.PointEditor.open(point);
      else toast('打卡点已更新，请重新选择');
      return;
    });
    $('#btn-reward-ok').addEventListener('click', () => $('#reward-overlay').classList.remove('show'));
    const modeBtn = $('#btn-map-mode');
    if (modeBtn) modeBtn.addEventListener('click', () => setMapMode(mapMode === 'otherworld' ? 'reality' : 'otherworld'));
    const routeModes = $('#route-mode-chips');
    if (routeModes) routeModes.addEventListener('click', e => {
      const b = e.target.closest('[data-route-mode]'); if (b) changeRouteMode(b.dataset.routeMode);
    });
    const challengeBtn = $('#btn-challenge');
    if (challengeBtn) challengeBtn.addEventListener('click', () => { if (nearest && nearest.point) openBattle(nearest.point.id); });
    const talkBtn = $('#btn-talk');
    if (talkBtn) talkBtn.addEventListener('click', () => { if (nearest && nearest.point) openNpcModal(nearest.point.id); });
    const startBtn = $('#btn-battle-start');
    if (startBtn) startBtn.addEventListener('click', () => startBattleFromModal());
    const battleNav = $('#btn-battle-nav');
    if (battleNav) battleNav.addEventListener('click', () => {
      const point = Store.state.pointsDB.find(p => p.id === battlePointId);
      if (!point) return toast('BOSS 所在打卡点已更新');
      const overlay = $('#battle-modal'); if (overlay) overlay.hidden = true;
      navigateToPoint(point);
    });
    const cancelBtn = $('#btn-battle-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', () => {
      try { Rewards.cancelBattle('give-up'); } catch (err) { toast(err.message); }
      stopBattleTick(); battleResultText = ''; renderBattleModal();
      refreshNearest();
    });
    const compBtn = $('#btn-npc-companion');
    if (compBtn) compBtn.addEventListener('click', () => toggleNpcCompanion());
    document.addEventListener('click', e => {
      const npcTalk = e.target.closest('[data-npc-talk]');
      if (npcTalk) { openNpcModal(npcTalk.dataset.npcTalk); return; }
      const bossChallenge = e.target.closest('[data-boss-challenge]');
      if (bossChallenge) { openBattle(bossChallenge.dataset.bossChallenge); return; }
    });
    $('#btn-clear').addEventListener('click', () => {
      if (!confirm('确定清空所有金币、徽章、藏品与打卡记录?')) return;
      try { Store.clearHistory(); MapView.setMe(Geo.loc); renderAll(); refreshNearest(); toast('已清空记录'); global.Cloud.schedule(); }
      catch (err) { toast(err.message); }
    });
    $('#btn-map-options').addEventListener('click', () => toggleMapOptions());
    $('#btn-map-options-close').addEventListener('click', () => toggleMapOptions(false));
    $('#btn-bg-toggle').addEventListener('click', () => controlBackground(Background.state.running ? 'stop' : 'start'));
    $('#btn-bg-settings').addEventListener('click', () => controlBackground('openSettings'));
    $('#btn-demo').addEventListener('click', startDemoMode);
    const amapTest = $('#btn-amap-test');
    if (amapTest) amapTest.addEventListener('click', () => testAmapConnection());
    bindAmapSettings();
    const nearRefresh = $('#btn-nearby-refresh');
    if (nearRefresh) nearRefresh.addEventListener('click', () => manualRefreshNearby());
    const nearMore = $('#btn-nearby-more');
    if (nearMore) nearMore.addEventListener('click', () => loadMoreNearby());
    $('#point-search').addEventListener('input', e => { pointSearch = e.target.value.trim().toLowerCase(); renderPointsList(); });
    $('#point-filters').addEventListener('click', e => {
      const b = e.target.closest('[data-point-filter]'); if (!b) return;
      pointFilter = b.dataset.pointFilter;
      $('#point-filters').querySelectorAll('button').forEach(node => node.classList.toggle('active', node === b));
      renderPointsList();
    });
    const attrCard = $('#attr-card');
    if (attrCard) attrCard.addEventListener('click', e => {
      const b = e.target.closest('[data-attr-add]'); if (!b) return;
      try {
        const st = Rewards.allocateAttribute(b.dataset.attrAdd);
        const item = st.items.find(it => it.key === b.dataset.attrAdd);
        renderAttributes();
        if (global.Cloud) global.Cloud.schedule();
        toast(`属性点已加到${item ? item.name : ''}`);
      } catch (err) { toast(err.message); }
    });
    const shopCard = $('#shop-card');
    if (shopCard) shopCard.addEventListener('click', e => {
      const buy = e.target.closest('[data-shop-buy]'), equip = e.target.closest('[data-shop-equip]');
      if (!buy && !equip) return;
      const id = buy ? buy.dataset.shopBuy : equip.dataset.shopEquip;
      const item = Rewards.SHOP_ITEMS.find(it => it.id === id);
      try {
        if (buy) Rewards.buyShopItem(id); else Rewards.equipShopItem(id);
        renderRewards();
        if (global.Cloud) global.Cloud.schedule();
        toast(`${buy ? '已购买' : '已装备'}${item ? item.label : '外观'}`);
      } catch (err) { toast(err.message); }
    });
  }

  async function addPointHere() {
    toggleMapOptions(false);
    const button = $('#btn-addpoint');
    if (!Geo.loc.simulating && (!Geo.isFresh() || Geo.loc.lastError)) {
      button.disabled = true;
      try {
        if (!await requestLocation()) return toast('定位未成功，请重新定位后再新建');
      } finally { button.disabled = false; }
    }
    global.PointEditor.open();
  }

  function onPointSaved(point, editing) {
    ensureMap();
    syncMapPoints();
    const visible = point.world === 'otherworld' ? mapMode === 'otherworld' : mapMode !== 'otherworld';
    if ($('#view-map').classList.contains('active') && visible) {
      MapView.focus(point, 17);
      MapView.openPoint(point.id);
    }
    refreshNearest();
    if ($('#view-points').classList.contains('active')) renderPointsList();
    syncBackgroundPoints();
    global.Cloud.schedule();
    toast(editing ? '打卡点已更新' : '打卡点已保存，可在「探索 → 我创建的」查看');
  }

  /* ---------- 定位流程 ---------- */
  async function requestLocation() {
    setStatus('正在请求定位权限…', 'wait');
    try {
      const loc = await Geo.getPosition();
      onLocation(loc);
      Geo.watch(onWatch);
      $('#perm-card').classList.add('hidden');
      return true;
    } catch (err) {
      $('#perm-hint').textContent = Geo.humanizeError(err);
      setStatus(Geo.humanizeError(err), 'err');
      return false;
    }
  }

  function onWatch(loc, err) {
    if (err) { setStatus(Geo.humanizeError(err), 'err'); return; }
    if (Geo.loc.simulating) return;
    onLocation(loc);
  }

  function onLocation(loc) {
    if (!Geo.isValidCoordinate(loc)) return;
    ensureMap();
    MapView.setMe(loc);
    if ($('#perm-card').classList.contains('hidden') === false) MapView.focus(loc, 17);
    $('#perm-card').classList.add('hidden');

    const owChanged = ensureOtherworldWorld(loc);
    if (owChanged) {
      syncMapPoints();
      if (mapMode === 'otherworld') syncOtherworldNpcs();
      syncBackgroundPoints();
    }
    setStatus('定位成功，附近地点已更新', 'ok');
    refreshNearest();
    maybeDiscover(loc);
    maybeOtherworldLuck();
  }

  // 异世界地图随机事件：触发率 / 好事率只按「运」定（在 rewards 里算），60s 只判一次。
  function maybeOtherworldLuck() {
    if (mapMode !== 'otherworld' || (Geo.loc && Geo.loc.simulating)) return;
    if (!global.Rewards || typeof global.Rewards.maybeOtherworldLuckEvent !== 'function') return;
    try {
      const ev = global.Rewards.maybeOtherworldLuckEvent();
      if (ev && ev.triggered) {
        toast('异世界奇遇 · ' + ev.name + '：' + ev.text +
          (ev.coinsDelta ? '（金币 ' + (ev.coinsDelta > 0 ? '+' : '') + ev.coinsDelta + '）' : '') +
          (ev.expDelta ? '（经验 +' + ev.expDelta + '）' : ''));
      }
    } catch (_) {}
  }

  // 城市主触发（路线 B）：城市 adcode 变化才自动拉 1 轮（首次进入该城市）；同城不自动；可手动「刷新附近」。
  function amapPoiConfigured() { return !!(global.MapAmap && global.MapAmap.isConfigured()); }
  // 当前区（现实地图定位卡 / 我的位置 popup）+ 异世界领地（区县 boundary，架空名）。
  const DISTRICT_CACHE_KEY = 'youjian_amap_district_v1';
  const DISTRICT_TTL = 7 * 24 * 3600 * 1000;
  function readDistrictCache(adcode) {
    try {
      const j = JSON.parse(localStorage.getItem(DISTRICT_CACHE_KEY) || 'null');
      if (j && j.adcode === adcode && Date.now() - j.ts < DISTRICT_TTL) return j;
    } catch (_) {}
    return null;
  }
  async function ensureTerritory(adcode) {
    if (!adcode || !global.MapAmap || !global.MapView) return;
    let hit = readDistrictCache(adcode);
    if (!hit) {
      try {
        const b = await global.MapAmap.districtBoundary(adcode);
        if (!b) return;
        hit = { adcode, name: global.MapView.otherworldTerritoryName(adcode), rings: b.rings, ts: Date.now() };
        try { localStorage.setItem(DISTRICT_CACHE_KEY, JSON.stringify(hit)); } catch (_) {}
      } catch (_) { return; }
    }
    if (typeof global.MapView.setOtherworldTerritory === 'function') global.MapView.setOtherworldTerritory(hit);
  }
  function applyDistrict(info) {
    if (!info) return;
    const name = info.district || '';
    if (global.MapView && typeof global.MapView.setCurrentDistrict === 'function') global.MapView.setCurrentDistrict(name);
    const el = $('#current-district');
    if (el) { el.textContent = name ? '当前：' + name : ''; el.hidden = !name; }
    if (info.adcode) ensureTerritory(info.adcode);
  }
  async function ensureCityAdcode(loc) {
    const cached = global.MapAmap && global.MapAmap.lastCity ? global.MapAmap.lastCity() : null;
    if (cached && cached.adcode && Geo.distanceMeters(cached, loc) <= 5000) { applyDistrict(cached); return cached.citycode || cached.adcode; }
    if (!amapPoiConfigured()) return '';
    try {
      const info = await global.MapAmap.reverseGeocode(loc);
      if (!info || !info.adcode) return '';
      global.MapAmap.setLastCity({ ...info, lat: loc.lat, lng: loc.lng, ts: Date.now() });
      applyDistrict(info);
      return info.citycode || info.adcode;
    } catch (_) { return ''; }
  }
  function maybeDiscover(loc) {
    if (!loc || loc.lat == null || !Geo.isFresh(loc) ||
        document.visibilityState === 'hidden' || navigator.onLine === false || networkBusy) return;
    // 配了高德：城市 adcode 变化才自动拉 1 轮（同城不自动，可手动「刷新附近」）。
    if (amapPoiConfigured()) { maybeDiscoverAmap(loc); return; }
    // 未配高德（旧版免 key 地图）：恢复原来的 OpenStreetMap 自动联网拉取（6h / 位移 500m 才重拉）。
    const d = Store.state.discovery || {};
    const center = d.center;
    const last = Number(d.lastSuccessAt) || 0;
    const near = center && Number.isFinite(center.lat) && Number.isFinite(center.lng) &&
      Geo.distanceMeters(center, loc) <= 500;
    if (last && near && Date.now() - last < 6 * 3600 * 1000) return;
    refreshFromNetwork({});
  }
  async function maybeDiscoverAmap(loc) {
    try {
      const city = await ensureCityAdcode(loc);
      if (!city) return;
      if (!global.POI.cityGate.enter(city)) return;   // 同城不自动（城市 adcode 没变）
      await refreshFromNetwork({ page: global.POI.cityGate.nextPage() });
    } catch (_) {}
  }

  // 把 POI.nearby 的变化反映到地图 / 列表。
  function presentNearby() {
    ensureMap();
    syncMapPoints();
    if (Geo.loc.lat != null) MapView.setMe(Geo.loc);
    renderAll(); refreshNearest(); syncBackgroundPoints();
  }

  // 联网拉取附近 POI：高德（主）→ 本地缓存(内存) → OSM（兜底）→ 保留当前目录。
  // 高德 POI 只进内存 POI.nearby，不写 state.pointsDB、不进备份。
  async function refreshFromNetwork(request = {}) {
    if (networkBusy) return;
    const base = Geo.loc.lat != null ? { lat: Geo.loc.lat, lng: Geo.loc.lng } : (Store.state.nearbyCenter || null);
    if (!base || !global.POI) return;
    networkBusy = true;
    const note = $('#network-note');
    const page = Math.max(1, Math.floor(Number(request.page) || 1));
    if (note) note.textContent = '正在联网拉取周边约 5 km 的真实地点…';
    try {
      const cfg = amapPoiConfigured() ? global.MapAmap.loadConfig() : {};
      if (cfg.jsKey) {
        try {
          const data = await global.POI.amapAround(base, {
            serviceHost: cfg.serviceHost, key: cfg.jsKey, securityJsCode: cfg.securityJsCode, page, pageSize: 25,
            fetcher: (url, init) => fetch(url, init)
          });
          const prev = page > 1 ? (global.POI.nearby || []) : [];
          const seen = new Set(prev.map(p => p.id));
          global.POI.setNearby(prev.concat(data.points.filter(p => !seen.has(p.id))));
          Store.setDiscovery({ center: base, lastSuccessAt: Date.now() });
          presentNearby();
          if (note) note.textContent = '高德地图 · 已载入 ' + global.POI.nearby.length + ' 个地点' +
            (data.hasMore ? '（还有更多，可点「加载更多」）' : '') + ' · \u00a9 高德地图';
          setStatus('附近地点已更新', 'ok');
          global.Cloud.schedule();
          return;
        } catch (err) {
          if (note) note.textContent = '高德地图暂不可用（' + String((err && err.message) || err).slice(0, 60) + '），回退 OpenStreetMap…';
          if (global.POI.nearby && global.POI.nearby.length) { presentNearby(); return; }
        }
      }
      // OSM 兜底：沿用现有 POI.loadAround（含其自身本地缓存）。
      const cloudOpts = global.Cloud.poiOptions();
      const opts = { ...cloudOpts, fallbackDirect: !!cloudOpts.proxyUrl, onProgress: info => {
        if (!note) return;
        if (info.phase === 'request') note.textContent = '联网拉取地点中 · 节点 ' + info.index + '/' + info.total;
        if (info.phase === 'retry') note.textContent = '当前节点暂不可用，正在切换…';
        if (info.phase === 'fallback') note.textContent = '专属服务器不可用，正在尝试直连公共地图节点…';
      } };
      const pts = await global.POI.loadAround(base, 240, opts);
      const meta = global.POI.lastResult || {};
      // 请求期间位置大幅移动，迟到结果不再替换目录。
      if (Geo.loc.lat != null && Geo.distanceMeters(base, Geo.loc) > 500) return;
      if (!pts.length) {
        const owChanged0 = ensureOtherworldWorld(base);
        if (owChanged0) { ensureMap(); syncMapPoints(); if (mapMode === 'otherworld') syncOtherworldNpcs(); }
        if (!meta.stale) Store.setDiscovery({ center: base, lastSuccessAt: Date.parse(meta.fetchedAt) || Date.now() });
        if (note) note.textContent = '已联网查询，周边暂无符合条件的真实地点；稍后会自动重试。';
        setStatus('周边暂无可用地点', 'wait');
        return;
      }
      global.POI.setNearby(pts);
      ensureOtherworldWorld(base);
      if (!meta.stale) Store.setDiscovery({ center: base, lastSuccessAt: Date.parse(meta.fetchedAt) || Date.now() });
      presentNearby();
      const source = meta.source === 'cache' ? (meta.stale ? '离线旧缓存' : '附近缓存') : meta.source === 'proxy' ? '专属服务器' : 'OpenStreetMap';
      const label = source + ' · 已生成 ' + pts.length + ' 个地点' + (meta.partial ? ' · 部分结果' : '');
      const report = meta.generation;
      if (note) note.textContent = label + (report ? ' · 筛除 ' + report.rejectedCount + ' 个不适合地点 / 合并 ' + report.duplicateCount + ' 个重复' : '') +
        '。到访前请确认开放时间与安全通行路径。';
      setStatus(label, meta.stale ? 'wait' : 'ok');
      global.Cloud.schedule();
    } catch (err) {
      let detail = '';
      const tries = (window.POI && window.POI.lastResult && Array.isArray(window.POI.lastResult.attempts) ? window.POI.lastResult.attempts : [])
        .filter(a => a.status !== 'ok' && a.error);
      if (tries.length) {
        detail = '（各节点：' + tries.slice(0, 3).map(a => {
          let host = '节点'; try { host = new URL(a.endpoint).host; } catch (_) {}
          return host.replace(/^overpass\.?/, '') + ' → ' + String(a.error).slice(0, 80);
        }).join('｜') + '）';
      }
      if (note) note.textContent = err.message + detail + '。已保留当前目录；稍后会自动重试。';
      setStatus('地图数据暂不可用，保留当前目录', 'err');
    } finally {
      networkBusy = false;
    }
  }

  function manualRefreshNearby() {
    global.POI.cityGate.restart();
    refreshFromNetwork({ page: global.POI.cityGate.nextPage() });
  }
  function loadMoreNearby() {
    refreshFromNetwork({ page: global.POI.cityGate.nextPage() });
  }

  function updateMotion() {
    document.documentElement.classList.toggle('motion-paused', document.visibilityState === 'hidden' || !$('#view-map').classList.contains('active'));
  }

  let backgroundBusy = false;
  let arrivalSeen = -1;
  async function controlBackground(action) {
    if (backgroundBusy) return;
    backgroundBusy = true; renderBackground();
    try {
      await Background[action]();
      if (action === 'start') { toast('锁屏到访已开启，锁屏后会持续记录到访'); syncBackgroundPoints(); }
      if (action === 'stop') toast('锁屏到访已停止');
    } catch (err) { toast(err.message); const hint = $('#bg-hint'); if (hint) hint.textContent = err.message; }
    finally { backgroundBusy = false; renderBackground(); }
  }
  function syncBackgroundPoints() {
    Background.syncPoints().catch(err => { const hint = $('#bg-hint'); if (hint) hint.textContent = '地点同步未成功：' + err.message; });
  }
  function toggleMapOptions(show) {
    const panel = $('#map-options'); if (!panel) return;
    const next = typeof show === 'boolean' ? show : panel.hidden;
    panel.hidden = !next;
    $('#btn-map-options').setAttribute('aria-expanded', String(next));
    if (next) renderBackground();
  }
  function renderBackground() {
    const text = $('#bg-state-text'); if (!text) return;
    const st = Background.state, native = Background.available();
    text.textContent = native ? (st.running ? '服务运行中 · 锁屏持续记录' : (st.lastError ? '异常：' + st.lastError : '未开启')) : '仅 Android 版可用';
    const btn = $('#btn-bg-toggle');
    if (btn) { btn.disabled = !native || backgroundBusy; btn.textContent = backgroundBusy ? '处理中…' : (st.running ? '停止' : '开启'); }
    const label = value => value === 'granted' ? '已允许' : value === 'denied' ? '未允许' : '待检查';
    const hint = $('#bg-hint');
    if (hint) hint.textContent = native
      ? '在打卡点范围内停留 20 秒，锁屏也会自动记一条「到访」。精确位置：' + label(st.permission) + ' / 后台位置：' + label(st.backgroundPermission) + ' / 通知：' + label(st.notificationPermission) + (st.pendingCount ? ' · 待同步 ' + st.pendingCount + ' 次' : '')
      : '当前为网页版，浏览器/PWA 无法保证锁屏持续定位。请安装 Android 版使用前台定位服务；iPhone 暂不支持。';
    const settings = $('#btn-bg-settings'); if (settings) settings.hidden = !native;
    const rows = Store.state.arrivals || [];
    const count = $('#arrival-count'); if (count) count.textContent = rows.length + ' 次';
    const list = $('#arrival-list');
    if (list) list.innerHTML = rows.length ? rows.slice(0, 10).map(row => '<li><strong>' + PixelIcons.img('pin', { size: 14, alt: '' }) + ' ' + escapeHtml(row.name) + '</strong><small>' +
      escapeHtml(new Date(row.ts).toLocaleString('zh-CN')) + ' · 停留 ' + Math.floor(row.dwellMs / 1000) + ' 秒 · 后台到访</small></li>').join('') :
      '<li>尚无后台到访。开启 Android 服务后，在地点范围内连续停留 20 秒。</li>';
    if (arrivalSeen >= 0 && rows.length > arrivalSeen) toast('收到 ' + (rows.length - arrivalSeen) + ' 条锁屏到访记录');
    arrivalSeen = rows.length;
  }

  /* ---------- 最近点 + 围栏判定 ---------- */
  function refreshNearest() {
    const s = Store.state;
    const pool = mapPoints();
    if (Geo.loc.lat == null || !pool.length) {
      nearest = null;
      renderPanel();
      return;
    }
    // 只在完全同距时优先最新自建点，不改变坐标和围栏判定。
    const scored = pool.map((p, index) => {
      const st = Rewards.pointStatus(p, Geo.loc);
      return { point: p, ...st, priority: p.custom ? index + 1 : 0 };
    }).sort((a, b) => a.dist - b.dist || b.priority - a.priority);

    pool.forEach(p => MapView.highlightPoint(p.id, false));
    scored.filter(x => x.inRange).forEach(x => MapView.highlightPoint(x.point.id, true));

    nearest = scored[0];
    renderPanel();
  }

  function renderPanel() {
    const edit = $('#panel-edit');
    edit.hidden = !nearest?.point.custom;
    edit.dataset.editPoint = nearest?.point.id || '';
    const panelNav = $('#btn-panel-nav');
    if (panelNav) panelNav.hidden = !nearest || !nearest.point;
    renderPanelActions();
    if (!nearest) {
      $('#panel-name').textContent = mapMode === 'otherworld' ? '附近暂无异世界打卡点' : '附近暂无打卡点';
      $('#panel-dist').textContent = mapMode === 'otherworld' ? '移动以探索异世界奇境' : '移动以探索附近地点';
      $('#panel-reward').textContent = '—';
      setBtn(false, '未在范围内');
      return;
    }
    const n = nearest, p = n.point;
    $('#panel-name').innerHTML = (Geo.loc.simulating ? PixelIcons.img('flag', { size: 14, alt: '演示定位' }) + ' ' : '') + escapeHtml(p.name);
    const dist = Geo.fmtDistance(n.dist);
    const repeat = n.count > 0 ? ` · 已完成${n.count}次` : '';
    $('#panel-dist').textContent = dist + (p.world === 'otherworld' ? ' · ' + pointCatLabel(p) : '') + (p.address ? ' · ' + p.address : '') + repeat;
    const meta = Store.CAT[p.cat] || Store.CAT['打卡'];
    $('#panel-reward').innerHTML = `${PixelIcons.img(pointIconKey(p), { size: 15, alt: '' })} +${p.reward}${PixelIcons.img('coin', { size: 14, alt: '金币' })}`;

    if (n.inRange) {
      if (!n.repeatOk) setBtn(false, '未满 24 小时，请稍后再来');
      else if (!n.photoVerified) setBtn(true, '上传照片打卡 · 首访 +5' + PixelIcons.img('gift', { size: 15, alt: '首访礼物' }));
      else setBtn(true, '上传新照片，再次打卡');
    } else {
      setBtn(false, `距 ${dist}`);
    }
  }

  // 异世界地图模式：到达 BOSS / NPC 半径内，打卡面板出现「挑战」/「对话」。
  function renderPanelActions() {
    const wrap = $('#panel-actions'), challengeBtn = $('#btn-challenge'), talkBtn = $('#btn-talk');
    if (!wrap || !challengeBtn || !talkBtn) return;
    wrap.hidden = true; challengeBtn.hidden = true; talkBtn.hidden = true; challengeBtn.disabled = false; talkBtn.disabled = false;
    if (mapMode !== 'otherworld' || !nearest || !nearest.point || !nearest.inRange) return;
    const p = nearest.point;
    if (typeof Rewards.npcForPoint === 'function') {
      const npc = Rewards.npcForPoint(p.id);
      if (npc) { talkBtn.hidden = false; wrap.hidden = false; talkBtn.textContent = '与 ' + (npc.type === 'passerby' ? '路人' : npc.type === 'task' ? '任务 NPC' : '好友 NPC') + ' 对话'; }
    }
    if (typeof Rewards.bossForPoint === 'function') {
      const boss = Rewards.bossForPoint(p.id);
      if (boss) {
        const st = Rewards.bossStatus(boss.id);
        challengeBtn.hidden = false; wrap.hidden = false;
        if (st && !st.unlocked) { challengeBtn.disabled = true; challengeBtn.textContent = '点亮全部节点后解锁大 BOSS'; }
        else if (st && st.cooling) { challengeBtn.disabled = true; challengeBtn.textContent = '冷却中 · ' + formatCooldown(st.remainingCooldownMs); }
        else if (st && st.defeated) challengeBtn.textContent = '再次挑战 ' + (boss.kind === 'big' ? '大 BOSS' : '小 BOSS');
        else challengeBtn.textContent = '挑战 ' + (boss.kind === 'big' ? '大 BOSS' : '小 BOSS');
      }
    }
  }
  function formatCooldown(ms) {
    const mins = Math.max(1, Math.ceil(ms / 60000));
    return mins >= 60 ? Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分' : mins + ' 分钟';
  }

  // 现实地图 / 异世界地图：底图 / NPC 层 / 旅迹-酒馆词条一起切换。
  function setMapMode(mode) {
    mapMode = mode === 'otherworld' ? 'otherworld' : 'reality';
    ensureMap();
    const frame = $('#app-frame'); if (frame) frame.dataset.mapMode = mapMode;
    if (global.Community && typeof global.Community.setMapMode === 'function') global.Community.setMapMode(mapMode);
    flashSocialTabFlip();
    if (global.MapView && typeof global.MapView.clearRoute === 'function') {
      try { global.MapView.clearRoute(); $('#route-chip').classList.add('hidden'); } catch (_) {}
    }
    if (mapMode === 'otherworld') ensureOtherworldWorld(Geo.loc.lat != null ? Geo.loc : defaultCenter());
    let active = false;
    if (MapView && typeof MapView.setMode === 'function') {
      const pending = MapView.setMode(mapMode);
      if (pending && typeof pending.then === 'function') {
        pending.then(ok => {
          if (mapMode !== 'otherworld') return;
          applyMapModeUi(ok);
          syncOtherworldNpcs();
          refreshNearest();
          if (!ok) setStatus('WebGL 不可用，异世界地图使用滤镜风格底图', 'wait');
        }).catch(() => { applyMapModeUi(false); activateCssFallback(); syncOtherworldNpcs(); });
      }
    }
    // 必须在 MapView.setMode 之后 syncMapPoints：内部 mapMode 已切换，才能把点位交给正确的容器（高德 / Leaflet）。
    syncMapPoints();
    applyMapModeUi(active);
    syncOtherworldNpcs();
    refreshNearest();
    toast(mapMode === 'otherworld' ? '已切换到异世界地图' : '已切回现实地图');
  }
  function applyMapModeUi(active) {
    const frame = $('#app-frame'); if (frame) frame.dataset.mapMode = mapMode;
    const btn = $('#btn-map-mode'), label = $('#btn-map-mode-text');
    const other = mapMode === 'otherworld';
    if (btn) {
      btn.setAttribute('aria-label', other ? '切换到现实地图' : '切换到异世界地图');
      btn.setAttribute('title', '切换现实地图 / 异世界地图');
      btn.classList.toggle('is-otherworld', other);
    }
    if (label) label.textContent = other ? '现实地图' : '异世界地图';
    const socialLabel = document.querySelector('.tab[data-view="social"] .lb');
    if (socialLabel) socialLabel.textContent = other ? '酒馆' : '旅迹';
    const socialIcon = $('#tab-social-icon') || document.querySelector('.tab[data-view="social"] .ic img');
    if (socialIcon) {
      const iconKey = other ? 'ow-tab-tavern' : 'sparkle';
      const nextSrc = global.PixelIcons && typeof global.PixelIcons.url === 'function'
        ? global.PixelIcons.url(iconKey)
        : (other ? 'assets/pixel/otherworld/ow-tab-tavern.png' : 'assets/pixel/stardust.png');
      if (socialIcon.getAttribute('src') !== nextSrc) socialIcon.setAttribute('src', nextSrc);
    }
    if (active === false && other && MapView && typeof MapView.isOtherworldActive === 'function' && !MapView.isOtherworldActive()) {
      // MapLibre 未启用（WebGL 不可用或加载失败）：保留现有底图 + CSS 滤镜皮。
    }
  }
  // 底栏「旅迹 / 酒馆」切换时的翻转动效（尊重 prefers-reduced-motion）。
  function flashSocialTabFlip() {
    const tab = document.querySelector('.tab[data-view="social"]');
    if (!tab || !tab.classList) return;
    tab.classList.remove('tab-flip');
    if (typeof tab.getBoundingClientRect === 'function') tab.getBoundingClientRect();
    tab.classList.add('tab-flip');
    if (flashSocialTabFlip._t) clearTimeout(flashSocialTabFlip._t);
    flashSocialTabFlip._t = setTimeout(() => tab.classList.remove('tab-flip'), 500);
  }
  function activateCssFallback() {
    const mapEl = $('#map'); if (mapEl) mapEl.classList.add('otherworld-fallback');
  }
  function syncOtherworldNpcs() {
    if (!MapView || typeof MapView.setOtherworldNpcs !== 'function') return;
    if (mapMode !== 'otherworld') { MapView.clearOtherworldNpcs(); return; }
    if (typeof Rewards.npcs !== 'function') return;
    const list = Rewards.npcs().slice();
    if (typeof Rewards.bosses === 'function') Rewards.bosses().forEach(b => list.push(b));
    MapView.setOtherworldNpcs(list);
  }

  /* ---------- BOSS 战斗弹窗（盲打提示 + 原地停留倒计时 + 结算） ---------- */
  function openBattle(pointId) {
    const boss = typeof Rewards.bossForPoint === 'function' ? Rewards.bossForPoint(pointId) : null;
    if (!boss) return toast('这里没有可挑战的 BOSS NPC');
    battleBossId = boss.id; battlePointId = boss.pointId; battleResultText = '';
    const overlay = $('#battle-modal'); if (!overlay) return;
    overlay.hidden = false;
    const card = overlay.querySelector('[role="dialog"]'); if (card && card.focus) card.focus();
    renderBattleModal();
    const active = Rewards.battleStatus();
    if (active && active.bossId === boss.id) startBattleTick();
  }
  function renderBattleModal() {
    if (!battleBossId) return;
    const boss = Rewards.bossById ? Rewards.bossById(battleBossId) : null;
    const st = boss && Rewards.bossStatus ? Rewards.bossStatus(battleBossId) : null;
    const battle = Rewards.battleStatus ? Rewards.battleStatus() : null;
    if (boss) {
      $('#battle-title').textContent = boss.kindName + ' · ' + boss.name;
      $('#battle-place').textContent = boss.pointName + ' · 到达地点围栏内后原地停留';
      const bIntro = $('#battle-intro'); if (bIntro) bIntro.textContent = [boss.intro, boss.line].filter(Boolean).join(' ');
    }
    const start = $('#btn-battle-start'), cancel = $('#btn-battle-cancel'), timer = $('#battle-timer'), desc = $('#battle-desc');
    const navBtn = $('#btn-battle-nav');
    if (navBtn) navBtn.hidden = !!(battle && battle.bossId === battleBossId);
    if (battle && battle.bossId === battleBossId) {
      if (start) start.hidden = true;
      if (cancel) cancel.hidden = false;
      if (timer) timer.hidden = false;
      if (desc) desc.textContent = '挑战进行中：请留在围栏范围内，离开范围本次挑战作废（可重新开始）。';
      const hint = $('#battle-hint');
      if (hint) hint.textContent = '模糊提示：' + (Rewards.blindHint ? Rewards.blindHint(battleBossId).text : '感觉能打') + '（不显示 BOSS 强度，盲打时有效属性强度含随机加成）';
      updateBattleTimer(battle);
      $('#battle-status').textContent = '停留倒计时结束后自动结算。';
      return;
    }
    if (start) { start.hidden = false; start.disabled = false; start.textContent = st && st.defeated ? '再次挑战' : '开始挑战（原地停留）'; }
    if (cancel) cancel.hidden = true;
    if (timer) timer.hidden = true;
    if (!st) return;
    const hint = $('#battle-hint');
    if (hint) {
      const h = Rewards.blindHint(battleBossId);
      hint.textContent = '模糊提示：' + h.text + '（提示正确率 ' + Math.round(h.accuracy * 100) + '%，不显示 BOSS 强度）';
    }
    if (desc) {
      const stay = Math.max(1, Math.round(st.stayMinutes));
      if (!st.unlocked) desc.textContent = '大 BOSS 尚未解锁：先在「藏品 → 异界远征」点亮本章全部节点。';
      else if (st.cooling) desc.textContent = '战败冷却中，还需 ' + formatCooldown(st.remainingCooldownMs) + ' 后才能再次挑战。';
      else desc.textContent = '本次需在围栏内原地停留 ' + stay + ' 分钟；离开围栏本次挑战作废，可重新开始。首杀奖励：' + rewardLabel(st.kind) + '。';
      if (start) start.disabled = !st.unlocked || st.cooling;
    }
    $('#battle-status').textContent = battleResultText || '';
  }
  function rewardLabel(kind) {
    const rules = Rewards.OTHERWORLD_RULES || {};
    const r = kind === 'big' ? rules.bigBossReward : rules.smallBossReward;
    return r ? r.coins + ' 金币 + ' + r.exp + ' 经验 + ' + r.attrPoints + ' 属性点' : '一次性奖励';
  }
  function startBattleFromModal() {
    if (!battleBossId) return;
    try {
      Rewards.startBattle(battleBossId);
      battleResultText = '';
      renderBattleModal(); startBattleTick(); refreshNearest();
      toast('挑战开始：请留在围栏内直到倒计时结束');
    } catch (err) { $('#battle-status').textContent = err.message; toast(err.message); }
  }
  function updateBattleTimer(battle) {
    const text = $('#battle-timer-text'), bar = $('#battle-timer-bar');
    const remain = Math.max(0, battle.endsAt - Date.now());
    const total = Math.max(1, battle.stayMs || battle.endsAt - battle.startedAt || 1);
    if (text) {
      const sec = Math.ceil(remain / 1000), m = Math.floor(sec / 60), s = sec % 60;
      text.textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }
    if (bar) bar.style.width = Math.max(0, Math.min(100, remain / total * 100)) + '%';
  }
  function stopBattleTick() { if (battleTick) { clearInterval(battleTick); battleTick = 0; } }
  function startBattleTick() {
    stopBattleTick();
    battleTick = setInterval(() => {
      const battle = Rewards.battleStatus ? Rewards.battleStatus() : null;
      if (!battle) { stopBattleTick(); return; }
      const point = Store.state.pointsDB.find(p => p.id === battle.pointId);
      if (point && Geo.loc && Geo.loc.lat != null) {
        const dist = Geo.distanceMeters(Geo.loc, point);
        if (Number.isFinite(dist) && dist > point.radius) {
          try { Rewards.cancelBattle('left-range'); } catch (_) {}
          stopBattleTick(); battleResultText = '已离开围栏范围，本次挑战作废（可重新开始）。';
          renderBattleModal(); refreshNearest(); toast('离开围栏，挑战作废');
          return;
        }
      }
      if (Date.now() >= battle.endsAt) {
        stopBattleTick();
        try {
          const res = Rewards.settleBattle();
          battleResultText = describeBattleResult(res);
          if (global.Cloud) global.Cloud.schedule();
          renderAll(); refreshNearest(); renderBattleModal();
          if (res.win) toast('挑战胜利！');
        } catch (err) { battleResultText = err.message; renderBattleModal(); }
        return;
      }
      updateBattleTimer(battle);
    }, 250);
  }
  function describeBattleResult(r) {
    if (r.win) {
      const parts = ['胜利！'];
      if (r.firstKill) parts.push('首杀奖励：+' + r.rewardCoins + ' 金币 · +' + r.rewardExp + ' 经验 · +' + r.rewardAttrPoints + ' 属性点');
      else parts.push('已击败过，本次不再重复发放首杀奖励');
      if (r.chapterCleared) parts.push('章节通关！');
      return parts.join(' · ');
    }
    return '败北… 扣除 ' + r.coinsLost + ' 金币，冷却至 ' + new Date(r.cooldownUntil).toLocaleString('zh-CN') + '。';
  }

  /* ---------- NPC 对话 / 故事任务 / 好友同行 ---------- */
  function openNpcModal(pointId) {
    let res;
    try { res = Rewards.talkNpc(pointId, { location: Geo.loc }); } catch (err) { toast(err.message); return; }
    npcModalPointId = pointId; npcModalNpcId = res.npc.id;
    const overlay = $('#npc-modal'); if (!overlay) return;
    overlay.hidden = false;
    const card = overlay.querySelector('[role="dialog"]'); if (card && card.focus) card.focus();
    $('#npc-title').textContent = res.npc.name;
    $('#npc-kicker').textContent = res.npc.typeName + (res.npc.role ? ' · ' + res.npc.role : '');
    $('#npc-place').textContent = res.npc.pointName;
    const introEl = $('#npc-intro'); if (introEl) introEl.textContent = res.intro || res.npc.intro || '';
    $('#npc-line').textContent = res.line;
    const taskBox = $('#npc-task');
    if (res.task) {
      taskBox.innerHTML = '<div class="npc-task__title">故事任务</div><p>到「' + escapeHtml(res.task.targetPointName || '指定地点') +
        '」完成一次照片打卡</p><span class="tavern-state">' + (res.task.done ? '已完成 · 已结交为好友' : '进行中') + '</span>' +
        '<small>奖励：30 金币 · 10 经验 · 1 属性点</small>';
    } else if (res.npc.type === 'passerby') {
      taskBox.innerHTML = '<p class="muted">这位路人只是路过，聊聊天就好。</p>';
    } else taskBox.innerHTML = '';
    const btn = $('#btn-npc-companion');
    if (btn) {
      btn.hidden = !res.friend;
      btn.textContent = res.friend && res.friend.companion ? '取消同行' : '同行（伙伴强度 10）';
    }
  }
  function toggleNpcCompanion() {
    if (!npcModalNpcId) return;
    try {
      const friends = Rewards.friendsList();
      const current = friends.find(f => f.id === npcModalNpcId);
      if (!current) return toast('完成故事任务后才能成为好友');
      Rewards.setCompanion(current.companion ? '' : npcModalNpcId);
      if (global.Cloud) global.Cloud.schedule();
      openNpcModal(npcModalPointId);
      renderAll(); refreshNearest();
      toast(current.companion ? '已取消同行' : '已同行：伙伴强度已加入属性强度');
    } catch (err) { toast(err.message); }
  }

  function setBtn(ready, text) {
    const b = $('#btn-checkin');
    b.disabled = !ready;
    b.classList.toggle('ready', !!ready);
    $('#btn-checkin-text').innerHTML = text;
  }

  /* ---------- 签到 ---------- */
  function doCheckin(point) {
    toggleMapOptions(false);
    refreshNearest();
    const target = point || nearest?.point;
    if (!target) return toast('请先进入签到范围');
    const status = Rewards.pointStatus(target, Geo.loc);
    if (!status.inRange) return toast('请先进入签到范围');
    if (!status.repeatOk) return toast('该地点打卡未满 24 小时，请稍后再来');
    global.Community.openCheckin(target, (p, evidence) => {
      // 打卡留档：高德点从内存 POI.nearby 复制进 pointsDB（含详情字段），永久保留。
      if (String(p.id).indexOf('amap:') === 0) { try { Store.archivePoint(p); } catch (_) {} }
      return Rewards.doCheckin(p, evidence);
    });
  }

  function finishCheckin(point, result) {
    MapView.clearRoute();
    const chip = $('#route-chip'); if (chip) chip.classList.add('hidden');
    if (navigator.vibrate) { try { navigator.vibrate(result.first ? [30, 40, 30] : 30); } catch (_) {} }
    refreshNearest(); renderAll(); showReward(point, result);
    if (mapMode === 'otherworld') syncOtherworldNpcs();
    $('#reward-overlay .reward-box').focus();
  }

  function reloadState() {
    syncMapPoints();
    if (mapMode === 'otherworld') syncOtherworldNpcs();
    renderAll(); refreshNearest();
  }

  function showReward(p, r) {
    const meta = Store.CAT[p.cat] || Store.CAT['打卡'];
    $('#reward-emoji').innerHTML = PixelIcons.img(r.first ? 'party' : 'repeat', { size: 56, alt: r.first ? '打卡成功' : '再次打卡' });
    $('#reward-title').textContent = r.first ? '照片打卡成功！' : '再次照片打卡';
    $('#reward-detail').innerHTML = `${PixelIcons.img(pointIconKey(p), { size: 16, alt: '' })} ${escapeHtml(p.name)}${p.world === 'otherworld' ? ' · ' + escapeHtml(pointCatLabel(p)) : ''}${r.first ? ' · 照片首访+5' : ''} · 连续${r.streak}天${r.checkin.simulated ? ' · 演示' : ''}`;
    $('#reward-points').innerHTML = `+${r.reward + (r.codexReward || 0) + (r.dailyReward || 0) + (r.expeditionReward || 0) + (r.storyReward || 0)} <img class="coin" src="assets/pixel/art/coin.png" alt="金币" width="20" height="20">`;
    const prizeBox = $('#reward-prize');
    prizeBox.innerHTML = r.first && r.souvenir
      ? Art.reward({ ...r.prize, code: r.souvenir.code }, 'reward-souvenir')
      : '';
    const nb = $('#reward-badges');
    nb.innerHTML = '';
    const px = (key, size, alt) => PixelIcons.img(key, { size: size || 15, alt: alt || '' });
    const coin = px('coin', 14, '金币');
    (r.newCodexCats || []).forEach(cat => nb.insertAdjacentHTML('beforeend', `<div class="newbadge">${px('medal')} 图鉴册集齐：${escapeHtml(cat)}册 · +${Rewards.CODEX_REWARD} ${coin}</div>`));
    if (r.otherworldCreature) nb.insertAdjacentHTML('beforeend', `<div class="newbadge">${px('paw')} 异世界图鉴：遇见「${escapeHtml(r.otherworldCreature.name)}」</div>`);
    (r.storyDone || []).forEach(done => nb.insertAdjacentHTML('beforeend', `<div class="newbadge">${px('medal')} 故事任务完成：${escapeHtml(done.npcName)} 成为好友 · +${r.storyReward} ${coin} · +${r.storyExp} ${px('sparkle')} · +${r.storyAttrPoints} 属性点</div>`));
    if (r.dailyReward) nb.insertAdjacentHTML('beforeend', `<div class="newbadge">${px('check')} 每日任务完成 · +${r.dailyReward} ${coin}</div>`);
    if (r.expReward) nb.insertAdjacentHTML('beforeend', `<div class="newbadge">${px('sparkle')} 经验 +${r.expReward}</div>`);
    $('#reward-overlay').classList.add('show');
    confetti();
  }

  function confetti() {
    const box = $('#confetti');
    box.innerHTML = '';
    const colors = ['#F2A04A', '#E8BB5C', '#8D7BF0', '#6F9BFF', '#E88AA0'];
    for (let i = 0; i < 44; i++) {
      const i2 = document.createElement('i');
      i2.style.left = Math.random() * 100 + '%';
      i2.style.top = (-10 - Math.random() * 30) + 'px';
      i2.style.background = colors[i % colors.length];
      i2.style.animationDuration = (1 + Math.random() * 1.2) + 's';
      i2.style.animationDelay = (Math.random() * .4) + 's';
      box.appendChild(i2);
    }
  }

  /* ---------- 渲染 ---------- */
  function renderAll() {
    renderTop();
    if ($('#view-points').classList.contains('active')) renderPointsList();
    renderRewards();
    renderBackground();
    if (mapMode === 'otherworld') syncOtherworldNpcs();
    if (global.Community) global.Community.renderAll();
  }

  function renderTop() {
    const s = Store.state;
    const lv = Rewards.adventurerLevel(s);
    $('#points-value').textContent = s.points;
    $('#level-subtitle').textContent = `冒险者 Lv.${lv.cur.lv}`;
  }

  function renderPointsList() {
    const s = Store.state, saved = s.social.savedPoints || {};
    const available = pointFilter === 'saved' ? Object.values(saved) : mapPoints();
    const cur = Geo.loc;
    const points = available.filter(p => {
      const st = Rewards.pointStatus(p, cur);
      if (pointFilter === 'custom' && !p.custom) return false;
      if (pointFilter === 'near' && (!Number.isFinite(st.dist) || st.dist > 2200)) return false;
      if (pointFilter === 'visited' && !st.photoVerified) return false;
      return !pointSearch || [p.name, p.cat, p.address, p.desc].join(' ').toLowerCase().includes(pointSearch);
    }).sort((a, b) => Geo.distanceMeters(cur, a) - Geo.distanceMeters(cur, b));
    $('#points-count').textContent = `${points.length} 个`;
    const wrap = $('#points-list'); wrap.innerHTML = '';
    if (!points.length) {
      const message = pointFilter === 'custom' && !pointSearch ? '前往地图，点「＋ 新建打卡点」记录当前位置'
        : pointFilter === 'saved' ? '遇见想去的地点，点一下 ' + PixelIcons.img('heart', { size: 14, alt: '' }) + ' 收藏'
        : pointFilter === 'near' && cur.lat == null ? '开启定位后查看附近地点' : '没有符合条件的地点，试试其他筛选';
      wrap.innerHTML = `<div class="empty"><img class="empty-art" src="assets/pixel/art/empty-map.png" alt="空地图插画" width="112" height="112"><p>${message}</p></div>`;
      return;
    }
    points.forEach(p => {
      const meta = Store.CAT[p.cat] || Store.CAT['打卡'], st = Rewards.pointStatus(p, cur);
      const iconKey = pointIconKey(p), catLabel = pointCatLabel(p);
      const dist = Number.isFinite(st.dist) ? Geo.fmtDistance(st.dist) : '未定位';
      const id = escapeHtml(p.id), title = escapeHtml(p.name);
      const chip = st.inRange && !st.repeatOk ? `<span class="chip chip-done">冷却中</span>` : `<button class="chip ${st.inRange ? 'chip-near' : 'chip-far'}" data-goto="${id}">${st.inRange ? '去拍照' : '查看'}</button>`;
      const thumb = p.coverId
        ? `<button class="point-thumb point-cover" data-view-photo="${escapeHtml(p.coverId)}" aria-label="查看 ${title} 的地点照片"><img class="real-photo" data-media="${escapeHtml(p.coverId)}" alt="地点照片" loading="lazy"></button>`
        : `<div class="point-thumb" style="background:${meta.color}1a">${Art.scene(p)}</div>`;
      wrap.insertAdjacentHTML('beforeend', `<div class="point-card">
        ${thumb}
        <div class="point-body">
          <div class="point-title">${title}${st.photoVerified ? `<span class="visited-flag" title="照片打卡完成">${PixelIcons.img('camera', { size: 14, alt: '照片打卡完成' })}</span>` : ''}<span class="tag ${p.custom ? 'tag-own' : ''}">${p.custom ? (p.demo ? '自建 · 模拟' : '自建') : PixelIcons.img(iconKey, { size: 14, alt: '' }) + escapeHtml(catLabel)}</span></div>
          ${p.custom && p.desc ? `<div class="point-description">${escapeHtml(p.desc)}</div>` : ''}
          <div class="point-meta"><span>${dist}</span><span>+${p.reward}${PixelIcons.img('coin', { size: 14, alt: '金币' })}</span>${st.collected ? `<span>${PixelIcons.img('medal', { size: 14, alt: '' })} 已收藏</span>` : ''}</div>
          ${pointDetailText(p) ? `<div class="point-detail">${escapeHtml(pointDetailText(p))}</div>` : ''}
          ${p.address ? `<div class="point-addr">${escapeHtml(p.address)}</div>` : ''}
          ${p.custom ? `<button class="text-button" data-edit-point="${id}">编辑打卡点</button>` : ''}
        </div>
        <div class="point-card-actions"><button class="save-point ${saved[p.id] ? 'saved' : ''}" data-save-point="${id}" aria-label="${saved[p.id] ? '取消想去' : '加入想去'} ${title}" aria-pressed="${!!saved[p.id]}">${PixelIcons.img('heart', { size: 20, alt: '' })}</button>${chip}</div>
      </div>`);
    });
    global.Media.hydrate(wrap);
    wrap.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => {
      const p = points.find(x => x.id === b.dataset.goto); if (!p) return;
      if (Rewards.pointStatus(p, Geo.loc).inRange) return doCheckin(p);
      navigateToPoint(p);
    }));
  }

  function renderSouvenirs() {
    const s = Store.state;
    const list = Object.values(s.souvenirs || {}).sort((a, b) => b.collectedAt - a.collectedAt);
    $('#souvenir-count').textContent = `${list.length} 枚`;
    const grid = $('#souvenir-grid');
    grid.innerHTML = '';
    if (!list.length) {
      grid.innerHTML = `<div class="empty"><img class="empty-art" src="assets/pixel/art/empty-collection.png" alt="空藏品插画" width="112" height="112"><p>在地点范围内上传一张照片，收藏专属纪念章</p></div>`;
      return;
    }
    list.forEach(sv => {
      grid.insertAdjacentHTML('beforeend', `
        <div class="souvenir">
          ${Art.reward({ id: sv.id, name: sv.name, icon: sv.icon, color: sv.color, code: sv.code, assetKey: sv.id })}
          <div class="souvenir-name">${escapeHtml(sv.name)}</div>
          <div class="souvenir-code">${escapeHtml(sv.code)}</div>
        </div>`);
    });
    grid.querySelectorAll('.souvenir').forEach((node, i) => {
      const sv = list[i]; if (!sv.photoId) return;
      node.insertAdjacentHTML('beforeend', `<button class="souvenir-photo" data-view-photo="${escapeHtml(sv.photoId)}"><img class="real-photo" data-media="${escapeHtml(sv.photoId)}" alt="${escapeHtml(sv.name)}的照片" loading="lazy"><span>${PixelIcons.img('camera', { size: 13, alt: '' })} 查看这次相遇</span></button>`);
    });
    global.Media.hydrate(grid).catch(() => {});
  }

  function renderCodex() {
    const grid = $('#codex-grid');
    if (!grid) return;
    const books = Rewards.codexBooks();
    $('#codex-summary').textContent = `${books.filter(b => b.claimed).length} / ${books.length} 册已集齐`;
    grid.innerHTML = '';
    books.forEach(b => {
      const pct = b.total ? Math.round(b.collected / b.total * 100) : 0;
      const head = `<div class="codex-head"><span class="codex-icon">${PixelIcons.img(b.icon, { size: 22, alt: '' })}</span><span class="codex-name">${escapeHtml(b.name)}</span><span class="codex-count">${b.collected} / ${b.total}</span></div>`;
      const emblem = `<div class="codex-emblem ${b.claimed ? 'got' : ''}"><span class="codex-emblem-ic">${PixelIcons.img(b.emblem.icon, { size: 14, alt: '' })}</span>${escapeHtml(b.emblem.name)} ${b.claimed ? '已获得' : '未获得'}</div>`;
      if (!b.total) {
        grid.insertAdjacentHTML('beforeend', `<div class="codex-book is-empty">${head}${emblem}<div class="codex-empty">暂无该类别地点</div></div>`);
        return;
      }
      const cells = b.items.map(it => it.collected
        ? `<div class="codex-cell got">${Art.reward(it.souvenir)}<div class="codex-cellname">${escapeHtml(it.name)}</div></div>`
        : `<div class="codex-cell locked"><div class="codex-sil">${Art.scene({ id: it.id, cat: b.cat })}</div><div class="codex-cellname">${escapeHtml(it.name)}</div></div>`
      ).join('');
      grid.insertAdjacentHTML('beforeend', `<div class="codex-book ${b.complete ? 'complete' : ''}">${head}<div class="codex-bar"><i style="width:${pct}%"></i></div>${emblem}<div class="codex-cells">${cells}</div></div>`);
    });
  }

  function renderOtherworldCodex() {
    const grid = $('#otherworld-grid');
    if (!grid) return;
    const books = Rewards.otherworldCodex();
    const open = books.filter(b => b.open), locked = books.filter(b => !b.open);
    const collected = open.reduce((n, b) => n + b.collected, 0);
    const total = open.reduce((n, b) => n + b.total, 0);
    $('#otherworld-summary').textContent = `已得 ${collected} / ${total} 只 · 其余 ${locked.length} 册未开放`;
    grid.innerHTML = '';
    open.forEach(b => {
      const pct = b.total ? Math.round(b.collected / b.total * 100) : 0;
      const head = `<div class="codex-head"><span class="codex-icon">${PixelIcons.img(Rewards.otherworldPinIcon ? Rewards.otherworldPinIcon(b.cat) : b.icon, { size: 22, alt: '' })}</span><span class="codex-name">${escapeHtml(b.name)}</span><span class="codex-count">已得 ${b.collected} / ${b.total}</span></div>`;
      if (!b.total) {
        grid.insertAdjacentHTML('beforeend', `<div class="codex-book is-empty">${head}<div class="codex-empty">暂无该类别地点</div></div>`);
        return;
      }
      const cells = b.items.map(it => `<div class="codex-cell ow-cell ${it.obtained ? 'got' : 'locked'}">
          <span class="ow-icon${it.obtained ? '' : ' ow-sil'}" aria-hidden="true">${PixelIcons.img(it.icon, { size: 36, alt: '' })}</span>
          <div class="codex-cellname">${escapeHtml(it.name)}</div>
          <div class="ow-place">${escapeHtml(it.pointName)}${it.obtained ? '' : ' · 未获得'}</div>
        </div>`).join('');
      grid.insertAdjacentHTML('beforeend', `<div class="codex-book otherworld-book ${b.complete ? 'complete' : ''}">${head}<div class="codex-bar"><i style="width:${pct}%"></i></div><div class="codex-cells">${cells}</div></div>`);
    });
    if (locked.length) grid.insertAdjacentHTML('beforeend', `<div class="exp-locked"><span class="exp-locked-title">其余册（${locked.length}）</span><div class="exp-locked-list">${locked.map(b => `<span class="exp-locked-chip">${PixelIcons.img(Rewards.otherworldPinIcon ? Rewards.otherworldPinIcon(b.cat) : b.icon, { size: 13, alt: '' })} ${escapeHtml(b.name)} · 未开放</span>`).join('')}</div></div>`);
  }

  function renderDailyTasks() {
    const box = $('#daily-card');
    if (!box) return;
    const v = Rewards.dailyTasks();
    const streak = v.streak;
    const list = v.tasks.map(t =>
      `<li class="daily-item ${t.done ? 'done' : ''}"><span class="daily-flag">${t.done ? PixelIcons.img('check', { size: 14, alt: '' }) : '·'}</span><span class="daily-title">${escapeHtml(t.title)}</span><span class="daily-reward">+${t.reward}</span><span class="daily-state">${t.done ? '已完成' : '未完成'}</span></li>`
    ).join('');
    box.innerHTML = `<div class="daily-head"><h3>${PixelIcons.img('calendar', { size: 16, alt: '' })} 每日任务</h3><span class="daily-date">${escapeHtml(v.date)}</span>` +
      `<span class="daily-streak${streak.signedToday ? ' got' : ''}">${PixelIcons.img('fire', { size: 14, alt: '' })} 连签 ${streak.count} 天</span>` +
      `<span class="daily-all ${v.allDone ? 'got' : ''}">三条全清 +${v.allBonus}${v.allClaimed ? ' ' + PixelIcons.img('check', { size: 12, alt: '' }) : ''}</span></div>` +
      `<ul class="daily-list">${list}</ul>`;
    const hint = $('#today-hint');
    const openExpedition = Rewards.expeditionChapters().filter(ch => ch.open)
      .map(ch => `${ch.name} ${ch.litCount}/${ch.total}`).join(' · ');
    if (hint) hint.textContent = `今日进度：${v.tasks.filter(t => t.done).length} / ${v.tasks.length} 条每日任务${v.allDone ? ' · 已全清' : ''} · 连签 ${streak.count} 天` +
      (openExpedition ? ` · 异界远征·${openExpedition}` : '');
  }

  function renderAttributes() {
    const box = $('#attr-card');
    if (!box) return;
    const st = Rewards.attributeStatus();
    const rows = st.items.map(it =>
      `<div class="attr-row"><span class="attr-name">${escapeHtml(it.name)}</span><span class="attr-value">${it.value}</span>` +
      `<button class="chip attr-add" data-attr-add="${it.key}" ${st.free > 0 ? '' : 'disabled'} aria-label="给${escapeHtml(it.name)}加 1 点属性点">＋</button></div>`
    ).join('');
    const weights = (Rewards.OTHERWORLD_RULES && Rewards.OTHERWORLD_RULES.attributeWeights) || { atk: 2, def: 1, luck: 3 };
    const attrs = st.attrs || Object.fromEntries((st.items || []).map(it => [it.key, Number(it.value) || 0]));
    const base = (Number(attrs.atk) || 0) * weights.atk + (Number(attrs.def) || 0) * weights.def + (Number(attrs.luck) || 0) * weights.luck;
    const strengthInfo = (typeof Rewards.attributeStrength === 'function') ? Rewards.attributeStrength() : null;
    const companionStrength = strengthInfo ? strengthInfo.companionStrength : 0;
    const totalStrength = strengthInfo ? strengthInfo.total : base;
    box.innerHTML = `<div class="attr-head"><h3>${PixelIcons.img('swords', { size: 16, alt: '' })} 属性点</h3><span class="attr-free">可用属性点 <b>${st.free}</b></span></div>` +
      `<div class="attr-rows">${rows}</div>` +
      `<p class="attr-strength">属性强度 <b>${totalStrength}</b> = 攻×${weights.atk} + 防×${weights.def} + 运×${weights.luck}${companionStrength ? ` + 伙伴强度 ${companionStrength}` : ''}</p>` +
      `<p class="attr-hint">每升 1 级得 1 点属性点，故事任务 / BOSS 首杀也奖励属性点；属性强度参与 BOSS 战斗判定（盲打不显示 BOSS 强度），第一版不可洗点。</p>`;
  }

  // 章节专属图标覆盖（其余章节直接用分类像素图标；统一映射见 js/pixel-icons.js）
  const EXPEDITION_ICON = { '景点': 'ow-pin-scenic' };

  function renderExpedition() {
    const box = $('#expedition-card');
    if (!box) return;
    const chapters = Rewards.expeditionChapters();
    const open = chapters.filter(ch => ch.open), locked = chapters.filter(ch => !ch.open);
    const allBosses = typeof Rewards.bossNpcs === 'function' ? Rewards.bossNpcs() : [];
    const openHtml = open.map(ch => {
      const pct = ch.total ? Math.round(ch.litCount / ch.total * 100) : 0;
      const nodes = ch.nodes.map(n => n.lit
        ? `<div class="exp-node got">${Art.reward(Rewards.prizeFor({ id: n.id, name: n.name, cat: ch.cat, reward: 0 }))}<div class="exp-nodename">${escapeHtml(n.name)}</div></div>`
        : `<div class="exp-node locked"><div class="exp-sil">${Art.scene({ id: n.id, cat: ch.cat })}</div><div class="exp-nodename">${escapeHtml(n.name)}</div></div>`
      ).join('');
      const big = ch.bigBoss || ch.boss || null;
      const status = ch.cleared || ch.complete
        ? (ch.claimed ? '已通关 · 大 BOSS 已讨伐' : '已通关')
        : ch.unlocked
          ? `${PixelIcons.img('swords', { size: 14, alt: '' })} 大 BOSS 已解锁：到「${escapeHtml(big ? big.name : '大 BOSS')}」所在围栏内挑战并战胜即通关`
          : (ch.total ? `首次照片打卡点亮节点；全部点亮后解锁大 BOSS${big ? '「' + escapeHtml(big.name) + '」' : ''}` : '暂无该类别地点');
      const bosses = allBosses.filter(b => b.chapter === ch.cat);
      const bossRows = bosses.length ? `<div class="exp-bosses">${bosses.map(b => `<span class="exp-boss-chip${b.kind === 'big' ? ' is-big' : ''}">${b.kind === 'big' ? '大 BOSS' : '小 BOSS'} · ${escapeHtml(b.name)}（${Math.round(b.baseMinutes)} 分钟）</span>`).join('')}</div>` : '';
      return `<div class="exp-chapter${ch.cleared || ch.complete ? ' complete' : ''}">
        <div class="exp-head"><span class="exp-icon">${PixelIcons.img(EXPEDITION_ICON[ch.cat] || ch.icon, { size: 24, alt: '' })}</span><span class="exp-name">${escapeHtml(ch.name)}</span><span class="exp-count">已点亮 ${ch.litCount} / ${ch.total}</span></div>
        <div class="exp-bar"><i style="width:${pct}%"></i></div>
        <div class="exp-status">${status}</div>
        ${bossRows}
        ${nodes ? `<div class="exp-nodes">${nodes}</div>` : ''}
        <div class="exp-reward">通关奖励：+${ch.reward} 金币 · +${ch.exp} 经验 · +2 属性点（大 BOSS 首杀，一次性）</div>
      </div>`;
    }).join('');
    const lockedHtml = locked.map(ch => `<span class="exp-locked-chip">${PixelIcons.img(Rewards.otherworldPinIcon ? Rewards.otherworldPinIcon(ch.cat) : ch.icon, { size: 13, alt: '' })} ${escapeHtml(ch.name)} · 未开放</span>`).join('');
    box.innerHTML = `<div class="exp-title"><h3>${PixelIcons.img('swords', { size: 16, alt: '' })} 异界远征</h3><span class="exp-sub">全节点点亮 → 解锁大 BOSS → 战胜通关</span></div>` +
      openHtml +
      `<div class="exp-locked"><span class="exp-locked-title">其余章节（${locked.length}）</span><div class="exp-locked-list">${lockedHtml}</div></div>`;
  }

  function renderShop() {
    const box = $('#shop-card');
    if (!box) return;
    const view = Rewards.shopStatus();
    const rows = view.items.map(item => {
      const kindName = item.kindName || item.kind;
      const state = item.owned
        ? `<span class="shop-state${item.equipped ? ' got' : ''}">${item.equipped ? '已装备' : '已拥有'}</span>`
        : `<span class="shop-state${item.affordable ? '' : ' poor'}">${item.affordable ? '可购买' : `金币不足 · 还差 ${item.price - view.coins}`}</span>`;
      const action = item.owned
        ? (item.equipped ? '<span class="shop-equipped">' + PixelIcons.img('check', { size: 12, alt: '' }) + ' 使用中</span>'
          : `<button class="chip shop-btn" data-shop-equip="${escapeHtml(item.id)}">装备</button>`)
        : `<button class="chip shop-btn${item.affordable ? '' : ' shop-poor'}" data-shop-buy="${escapeHtml(item.id)}">购买 ${item.price} 金币</button>`;
      return `<div class="shop-item${item.owned ? ' owned' : ''}${item.equipped ? ' equipped' : ''}">
        <span class="shop-icon">${PixelIcons.img(item.icon, { size: 32, alt: '' })}</span>
        <div class="shop-info"><div class="shop-name">${escapeHtml(item.label)}</div>
          <div class="shop-meta"><span class="tag">${kindName}</span><span class="shop-price">${item.price} 金币</span>${state}</div></div>
        <div class="shop-action">${action}</div>
      </div>`;
    }).join('');
    box.innerHTML = `<div class="shop-title"><h3>${PixelIcons.img('cart', { size: 16, alt: '' })} 异世界商店</h3><span class="shop-coins">金币 <b>${view.coins}</b></span></div>` +
      `<div class="shop-list">${rows}</div>` +
      `<p class="shop-hint">第一版仅售 3 件纯外观：无属性加成、不抽奖、不退款。</p>`;
  }

  function renderEquipped() {
    const view = Rewards.shopStatus();
    const title = view.equipped.title;
    document.querySelectorAll('[data-equip-title]').forEach(node => {
      node.hidden = !title;
      node.textContent = title ? title.label : '';
    });
    const framed = !!view.equipped.frame;
    document.querySelectorAll('[data-profile-avatar]').forEach(node => {
      node.classList.toggle('avatar-frame-stardust', framed);
    });
  }

  function renderRewards() {
    const s = Store.state;
    renderDailyTasks();
    renderAttributes();
    renderExpedition();
    renderShop();
    renderEquipped();
    const collected = Rewards.collectedCount(s);
    const lv = Rewards.adventurerLevel(s);
    $('#hero-level').textContent = `冒险者 Lv.${lv.cur.lv}`;
    $('#hero-points').textContent = s.points;
    $('#me-level').textContent = `冒险者 Lv.${lv.cur.lv}`;
    $('#me-name').textContent = s.profile.name;
    $('#me-points').textContent = s.pointsDB.filter(p => p.real).length;
    $('#me-places').textContent = Object.keys(s.achievement.visited).length;
    $('#me-souvenirs').textContent = collected;
    $('#me-sim').innerHTML = Geo.loc.simulating ? '开启 ' + PixelIcons.img('flag', { size: 14, alt: '' }) : '关闭';

    $('#stat-checkins').textContent = s.achievement.total;
    $('#stat-places').textContent = Object.keys(s.achievement.visited).length;
    const legacyPoints = Rewards.legacyPoints(s);
    $('#legacy-records').hidden = !legacyPoints && !s.legacyBadges.length && !Object.keys(s.legacySouvenirs).length;
    $('#legacy-summary').textContent = `升级前金币 ${legacyPoints} · 旧徽章 ${s.legacyBadges.length} 枚 · 旧纪念章 ${Object.keys(s.legacySouvenirs).length} 枚。`;

    const span = lv.next ? lv.next.min - lv.cur.min : 1;
    const done = lv.next ? lv.exp - lv.cur.min : 1;
    const pct = lv.next ? Math.max(0, Math.min(100, done / span * 100)) : 100;
    $('#prog-cur').textContent = lv.exp;
    $('#prog-next').textContent = lv.next ? `经验 ${lv.exp} / ${lv.next.min} · 离下一级还差 ${lv.remaining} 经验` : `经验 ${lv.exp} · 已满级`;
    $('#prog-bar').style.width = pct + '%';

    renderSouvenirs();
    renderCodex();
    renderOtherworldCodex();

    const h = $('#history-list');
    h.innerHTML = '';
    if (!s.checkins.length) { h.innerHTML = '<div class="empty">还没有打卡记录</div>'; return; }
    s.checkins.forEach(c => {
      const d = new Date(c.ts);
      const t = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const meta = Store.CAT[c.cat] || Store.CAT['打卡'];
      h.insertAdjacentHTML('beforeend', `
        <div class="hist">
          <div class="h-ic">${c.photoId ? `<button class="history-photo-button" data-view-photo="${escapeHtml(c.photoId)}" aria-label="查看 ${escapeHtml(c.name)} 的打卡照片"><img class="real-photo" data-media="${escapeHtml(c.photoId)}" alt="打卡照片" loading="lazy"></button>` : PixelIcons.img(meta.icon, { size: 24, alt: '' })}</div>
          <div class="h-body"><div class="h-name">${escapeHtml(c.name)}${c.first ? ' <span class="first-flag">首访</span>' : ''}</div>
          <div class="h-time">${t} · ${c.photoId ? '照片打卡' : '历史无图记录'}${c.simulated ? ' · 演示' : ''}</div></div>
          <div class="h-pts">+${c.reward}</div>
        </div>`);
    });
    global.Media.hydrate(h).catch(() => {});
  }

  /* ---------- 高德地图密钥（BYOK 设置页） ---------- */
  function renderAmapSettings() {
    const cfg = global.MapAmap ? global.MapAmap.loadConfig() : { jsKey: '', securityJsCode: '', serviceHost: '' };
    const k = $('#amap-jskey'), s = $('#amap-security'), h = $('#amap-service'), badge = $('#amap-badge');
    if (k) k.value = cfg.jsKey; if (s) s.value = cfg.securityJsCode; if (h) h.value = cfg.serviceHost;
    if (badge) badge.textContent = cfg.jsKey ? '已配置' : '未配置';
  }
  function amapSettingsForm() {
    return {
      jsKey: $('#amap-jskey') ? $('#amap-jskey').value.trim() : '',
      securityJsCode: $('#amap-security') ? $('#amap-security').value.trim() : '',
      serviceHost: $('#amap-service') ? $('#amap-service').value.trim() : ''
    };
  }
  function bindAmapSettings() {
    const form = $('#amap-form'); if (!form) return;
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (global.MapAmap) global.MapAmap.saveConfig(amapSettingsForm());
      renderAmapSettings();
      toast('已保存高德地图密钥，刷新页面后生效');
      setStatus('高德地图密钥已保存，刷新页面后生效', 'ok');
    });
  }
  async function testAmapConnection() {
    const st = $('#amap-status');
    const cfg = amapSettingsForm();
    if (!cfg.jsKey) { if (st) st.textContent = '请先填写 JS API key'; return; }
    if (global.MapAmap) global.MapAmap.saveConfig(cfg);
    if (st) st.textContent = '测试连接中…';
    try {
      const loc = Geo.loc && Geo.loc.lat != null ? Geo.loc : defaultCenter();
      const info = await global.MapAmap.reverseGeocode(loc);   // 1 次轻量 AMap.Geocoder 逆地理
      if (st) st.textContent = '连接成功：' + (info.district || info.city || info.adcode || 'OK');
      toast('高德地图连接成功');
    } catch (err) {
      if (st) st.textContent = '连接失败：' + String((err && err.message) || err);
    }
  }

  /* ---------- 状态条 / Toast ---------- */
  function setStatus(text, type) {
    $('#map-status-text').textContent = text;
    const dot = $('#map-status-dot');
    dot.className = 'dot' + (type === 'err' ? ' err' : type === 'wait' ? ' warn' : '');
  }

  let toastTimer;
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms || 1900);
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

  /* ---------- 模拟定位 ---------- */
  function toggleSimulate() {
    ensureMap();
    if (Geo.loc.simulating) {
      Geo.clearSimulated();
      MapView.clearSim();
      $('#btn-simulate').classList.remove('on');
      $('#me-sim').textContent = '关闭';
      toast('已关闭模拟定位,恢复真实定位');
      setStatus('已恢复真实定位', 'ok');
      if (Geo.loc.lat != null) MapView.setMe(Geo.loc);
      refreshNearest();
      return;
    }
    const base = Geo.loc.lat != null ? Geo.loc : ((nearest && nearest.point) || defaultCenter());
    const start = { lat: base.lat + 0.0012, lng: base.lng + 0.0008 };
    Geo.setSimulated(start.lat, start.lng);
    MapView.setSim(start);
    MapView.focus(start, 18);
    $('#btn-simulate').classList.add('on');
    $('#me-sim').innerHTML = '开启 ' + PixelIcons.img('flag', { size: 14, alt: '' });
    toast('模拟定位已开启，拖动橙色点到打卡点即可测试');
    setStatus('模拟定位中(拖动橙点)', 'ok');
    refreshNearest();
  }

  // 拖动模拟点时调用(入参已是 WGS-84)
  function onSimDrag(lat, lng) {
    Geo.setSimulated(lat, lng);
    setStatus('模拟定位中(拖动橙点)', 'ok');
    refreshNearest();
  }

  /* ---------- 暴露 ---------- */
  global.App = { onSimDrag, onPointSaved, toast, requestLocation, finishCheckin, reloadState, renderAll };

  // 已授权时静默续用定位
  if (Geo.supported && navigator.permissions) {
    navigator.permissions.query({ name: 'geolocation' }).then(res => {
      if (res.state === 'granted') requestLocation();
    }).catch(() => {});
  }
})(window);
