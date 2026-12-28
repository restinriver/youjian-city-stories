/* 探索页定位刷新自测：node tests/test_points_refresh.cjs（由 test_core.cjs 接入）
 * 证明：定位 watch 多次回调只更新最近点面板，不重建「探索」列表 DOM。 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');

// 1) 源码约束：refreshNearest 不再重绘列表；renderAll / onPointSaved 只在探索页 active 时重绘
const refreshNearest = appSrc.match(/function refreshNearest\(\) \{([\s\S]*?)\n  \}/);
assert.ok(refreshNearest, '存在 refreshNearest');
assert.ok(!/renderPointsList/.test(refreshNearest[1]), 'refreshNearest 不触发 renderPointsList');
const renderAll = appSrc.match(/function renderAll\(\) \{([\s\S]*?)\n  \}/);
assert.ok(renderAll, '存在 renderAll');
assert.ok(/if \(\$\('#view-points'\)\.classList\.contains\('active'\)\) renderPointsList\(\);/.test(renderAll[1]), 'renderAll 仅在探索页 active 时渲染列表');
const onPointSaved = appSrc.match(/function onPointSaved\([^)]*\) \{([\s\S]*?)\n  \}/);
assert.ok(onPointSaved, '存在 onPointSaved');
assert.ok(!/if \(!\$\('#view-points'\)/.test(onPointSaved[1]), 'onPointSaved 不再在非探索页改列表');
assert.ok(/if \(\$\('#view-points'\)\.classList\.contains\('active'\)\) renderPointsList\(\);/.test(onPointSaved[1]), 'onPointSaved 只在探索页 active 时重绘列表');
assert.ok(/if \(v === 'points'\) renderPointsList\(\);/.test(appSrc), '进入探索页时渲染一次');

// 2) vm 行为测试：进入探索页后连续 watch 多次不重建 DOM
function makeEl() {
  const classes = new Set();
  const listeners = {};
  const writes = [];
  const el = {
    dataset: {}, style: {}, hidden: false, disabled: false, value: '', checked: false,
    textContent: '', className: '',
    classList: {
      add(...cs) { cs.forEach(c => classes.add(c)); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      toggle(c, force) { const on = force === undefined ? !classes.has(c) : !!force; if (on) classes.add(c); else classes.delete(c); return on; },
      contains(c) { return classes.has(c); }
    },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    dispatch(type, ev) { (listeners[type] || []).forEach(fn => fn(ev || {})); },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    insertAdjacentHTML(pos, html) { el._html += html; },
    setAttribute() {}, getAttribute() { return null; }, focus() {}, click() { el.dispatch('click', {}); },
    _html: '', _writes: writes, _listeners: listeners
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html; },
    set(v) { writes.push(v); el._html = v; }
  });
  return el;
}

const byId = new Map();
const getEl = sel => { if (!byId.has(sel)) byId.set(sel, makeEl()); return byId.get(sel); };
const views = { map: makeEl(), points: makeEl(), social: makeEl(), rewards: makeEl(), me: makeEl() };
views.map.classList.add('active');
const tabs = ['map', 'points', 'social', 'rewards', 'me'].map(name => {
  const t = makeEl(); t.dataset.view = name; if (name === 'map') t.classList.add('active'); return t;
});
const docListeners = {};
const winListeners = {};
const document = {
  visibilityState: 'visible',
  documentElement: makeEl(),
  querySelector(sel) { if (sel.startsWith('#view-') && views[sel.slice(6)]) return views[sel.slice(6)]; return getEl(sel); },
  querySelectorAll(sel) { return sel === '.tab' ? tabs : sel === '.view' ? Object.values(views) : []; },
  addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
  createElement() { return makeEl(); }
};

let watchHandler = null;
const ST = { '景点': { icon: 'category-scenic', color: '#abcdef' } };
const state = {
  points: 0, pointsDB: [
    { id: 'p1', name: '外滩观景台', cat: '景点', reward: 5, lat: 31.2304, lng: 121.4737, custom: false },
    { id: 'p2', name: '城隍庙', cat: '景点', reward: 8, lat: 31.227, lng: 121.492, custom: false }
  ],
  profile: { name: '测试者', bio: '' }, souvenirs: {}, checkins: [], arrivals: [],
  social: { savedPoints: {} }, achievement: { total: 0, visited: {} },
  legacyBadges: [], legacySouvenirs: {}, discovery: {}
};
const sandbox = {
  console, JSON, Math, Number, String, Array, Object, Map, Set, Date, URLSearchParams,
  document, location: { search: '' }, navigator: { onLine: false, permissions: undefined },
  setTimeout: () => 0, clearTimeout: () => {}, confirm: () => true,
  addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
  dispatchEvent() {},
  Store: {
    state, CAT: ST,
    transaction(fn) { fn(state); }
  },
  Geo: {
    loc: { lat: 31.2304, lng: 121.4737, simulating: false }, supported: false,
    isFresh: () => true, isValidCoordinate: () => true,
    distanceMeters: (a, b) => Math.hypot(a.lat - b.lat, a.lng - b.lng) * 111000,
    fmtDistance: d => Math.round(d) + 'm'
  },
  Rewards: {
    ATTRIBUTES: [{ key: 'body', name: '体魄' }],
    pointStatus: () => ({ dist: 120, inRange: false, repeatOk: true, photoVerified: false, collected: false, count: 0 }),
    adventurerLevel: () => ({ cur: { lv: 1 }, next: null, exp: 0, remaining: 0 }),
    collectedCount: () => 0, legacyPoints: () => 0,
    dailyTasks: () => ({ tasks: [], streak: { signedToday: false, count: 0 }, allDone: false, allBonus: 0, allClaimed: false }),
    attributeStatus: () => ({ items: [], free: 0 }),
    expeditionChapters: () => [], shopStatus: () => ({ items: [], coins: 0, equipped: {} }),
    codexBooks: () => [], otherworldCodex: () => []
  },
  MapView: {
    init: () => ({}), resize() {}, clearPoints() {}, upsertPoint() {}, highlightPoint() {},
    setMe() {}, focus() {}, openPoint() {}, clearRoute() {}, showRoute: async () => null, setSim() {}, clearSim() {}
  },
  Art: { scene: () => '<div class="art"></div>', reward: () => '' },
  PixelIcons: { img: () => '<img class="px-icon" alt="">', url: () => 'assets/pixel/ui/pin.png' },
  BackgroundTracking: {
    state: { running: false, lastError: null, permission: null, backgroundPermission: null, notificationPermission: null, pendingCount: 0 },
    available: () => false, subscribe() {}, init(opts) { watchHandler = opts.onLocation; },
    syncPoints: async () => {}, start: async () => {}, stop: async () => {}, openSettings: async () => {}
  },
  Community: { init() {}, renderAll() {}, renderFeed() {}, openCheckin() {}, renderProfile() {} },
  PointEditor: { open() {} },
  Media: { hydrate: () => Promise.resolve() },
  Cloud: { schedule() {}, poiOptions: () => ({}) },
  POI: { loadAround: async () => [] }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(appSrc, sandbox, { filename: 'js/app.js' });
(docListeners.DOMContentLoaded || []).forEach(fn => fn());
assert.ok(watchHandler, '定位 watch 回调已注册');
assert.ok(sandbox.App && typeof sandbox.App.renderAll === 'function', 'App 已暴露');

const listEl = getEl('#points-list');
const clickTab = name => tabs.find(t => t.dataset.view === name).dispatch('click', {});
assert.strictEqual(listEl._writes.length, 0, '初始在地图页时不渲染探索列表');
clickTab('points');
assert.strictEqual(listEl._writes.length, 1, '进入探索页渲染一次');
assert.ok(listEl.innerHTML.includes('外滩观景台'), '探索列表已生成地点卡片');
const htmlAfterEnter = listEl.innerHTML;

for (let i = 0; i < 5; i += 1) {
  const loc = { lat: 31.2304 + i * 0.0002, lng: 121.4737 + i * 0.0001, simulating: false };
  sandbox.Geo.loc = loc;
  watchHandler(loc, null);
}
assert.strictEqual(listEl._writes.length, 1, '连续 5 次定位 watch 回调不重建探索列表 DOM');
assert.strictEqual(listEl.innerHTML, htmlAfterEnter, '探索列表 DOM 内容保持不变（不滚回顶部）');

sandbox.App.renderAll();
assert.strictEqual(listEl._writes.length, 2, '探索页 active 时数据刷新 renderAll 会重绘一次');
clickTab('map');
sandbox.App.renderAll();
assert.strictEqual(listEl._writes.length, 2, '非探索页 renderAll 不重绘列表');
clickTab('points');
assert.strictEqual(listEl._writes.length, 3, '再次进入探索页只刷新一次');

console.log('POINTS REFRESH TESTS PASSED: watch callbacks never rebuild the explore list DOM');
