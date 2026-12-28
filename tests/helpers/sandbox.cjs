/* 测试用 vm 沙盒：加载 storage/geo/rewards + 目录夹具，假时钟。 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const KEY = 'tudaka_state_v1';
const DAY = 24 * 3600 * 1000;
const START = new Date(2026, 11, 12, 12).getTime();
const ROOT = path.resolve(__dirname, '..', '..');

function runtime(initial) {
  let clock = START;
  const disk = new Map();
  if (initial) disk.set(KEY, JSON.stringify(initial));
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  }
  const sandbox = {
    console, Date: ClockDate, Math, JSON, Number, String, Array, Object, Map, Set,
    Infinity, NaN, setTimeout, URLSearchParams,
    localStorage: { getItem: k => disk.has(k) ? disk.get(k) : null, setItem: (k, v) => disk.set(k, String(v)), removeItem: k => disk.delete(k) },
    navigator: { geolocation: null }, location: { search: '' },
    document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, createElement() { return {}; }, body: {} }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'catalog.js'), 'utf8'), context, { filename: 'catalog.js' });
  ['storage', 'geo', 'rewards'].forEach(name => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', name + '.js'), 'utf8'), context, { filename: name + '.js' });
  });
  sandbox.Store.initializeCatalog();
  return Object.assign(sandbox, { disk, now: () => clock, advance: ms => { clock += ms; } });
}

function photo(r, point, id, extra = {}) {
  r.Store.saveMedia({ id, kind: 'photo', mime: 'image/jpeg', createdAt: r.now(), pointId: point.id });
  assert.strictEqual(r.Store.isPhotoReady(id), true, '保存照片后有一次性授权');
  return { photoId: id, caption: '', shared: false, simulated: false, location: { lat: point.lat, lng: point.lng }, ...extra };
}

module.exports = { runtime, photo, DAY, START, KEY };
