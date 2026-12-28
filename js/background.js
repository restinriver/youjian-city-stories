/* Android 原生后台定位桥；网页/PWA 明确返回不支持，不以计时器伪装后台服务。 */
(function (global) {
  const pending = new Map(), subscribers = new Set();
  let sequence = 0, initialized = false, draining = null, callback = null;
  let state = { platform: 'web', supported: false, running: false, permission: 'unknown',
    backgroundPermission: 'unknown', notificationPermission: 'unknown', lastLocation: null,
    pendingCount: 0, lastError: '' };
  const available = () => !!(global.YoujianNative && typeof global.YoujianNative.postMessage === 'function');
  const snapshot = () => ({ ...state, lastLocation: state.lastLocation ? { ...state.lastLocation } : null });
  function emit() { for (const fn of subscribers) { try { fn(snapshot()); } catch (_) {} } }
  function error(message, code) { const err = new Error(message); err.code = code; return err; }
  function request(type, payload = {}, timeoutMs = 15000) {
    if (!available()) return Promise.reject(error('当前是网页版；锁屏持续定位需要安装 Android 版并授予权限', 'NATIVE_UNAVAILABLE'));
    const id = 'req-' + Date.now().toString(36) + '-' + (++sequence);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(error('原生定位服务响应超时，请返回应用后重试', 'NATIVE_TIMEOUT')); }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try { global.YoujianNative.postMessage(JSON.stringify({ id, type, payload })); }
      catch (err) { clearTimeout(timer); pending.delete(id); reject(err); }
    });
  }
  function deliverLocation(location) {
    if (!location || !global.Geo) return;
    try {
      const loc = global.Geo.acceptExternalPosition(location);
      if (callback && !loc.simulating) callback(loc);
    } catch (_) { /* 过期/乱序定位不能恢复为当前可打卡坐标。 */ }
  }
  function applyStatus(value) {
    if (!value || value.platform !== 'android' || value.supported !== true) throw error('原生定位状态无效', 'INVALID_STATUS');
    state = { ...state, platform: 'android', supported: true, running: value.running === true,
      permission: String(value.permission || 'unknown'), backgroundPermission: String(value.backgroundPermission || 'unknown'),
      notificationPermission: String(value.notificationPermission || 'unknown'),
      pendingCount: Number.isSafeInteger(value.pendingCount) ? Math.max(0, value.pendingCount) : 0,
      lastLocation: value.lastLocation && global.Geo.isValidCoordinate(value.lastLocation) ? { ...value.lastLocation } : null,
      lastError: typeof value.lastError === 'string' ? value.lastError : '' };
    emit();
    if (state.running && state.lastLocation) deliverLocation(state.lastLocation);
    return snapshot();
  }
  function receive(event) {
    const data = event.detail;
    if (!data || typeof data !== 'object') return;
    if (typeof data.id === 'string' && pending.has(data.id)) {
      const item = pending.get(data.id); clearTimeout(item.timer); pending.delete(data.id);
      if (data.ok === true) item.resolve(data.result);
      else item.reject(error(data.error && data.error.message || '原生定位调用失败', data.error && data.error.code || 'NATIVE_ERROR'));
    } else if (data.type === 'location') {
      deliverLocation(data.location);
    } else if (data.type === 'status') {
      try { applyStatus(data.status); } catch (_) {}
    }
  }
  async function refresh() {
    if (!available()) { emit(); return snapshot(); }
    return applyStatus(await request('status'));
  }
  // 先原子保存网页记录，成功后才 ack；中断/配额失败可重试，重复响应不会重复记账。
  async function drainVisits() {
    if (!available()) return { added: 0, ids: [] };
    if (draining) return draining;
    draining = (async () => {
      const result = await request('drainVisits');
      if (!result || !Array.isArray(result.visits)) throw error('后台到访记录结构无效', 'INVALID_VISITS');
      if (!result.visits.length) return { added: 0, ids: [] };
      const saved = await global.Store.runExclusive(() => global.Store.mergeArrivalVisits(result.visits));
      emit();
      if (saved.added && global.Cloud) global.Cloud.schedule();
      await request('ackVisits', { ids: saved.ids });
      state.pendingCount = Math.max(0, state.pendingCount - saved.ids.length); emit();
      return saved;
    })().catch(err => { state.lastError = err.message; emit(); throw err; }).finally(() => { draining = null; });
    return draining;
  }
  function pointsPayload() {
    return global.Store.state.pointsDB.filter(p => p && p.world !== 'otherworld' && global.Geo.isValidCoordinate(p)).slice(0, 1000)
      .map(({ id, name, lat, lng, radius }) => ({ id, name, lat, lng, radius }));
  }
  async function start() {
    if (global.Geo.loc.simulating) throw error('请先关闭模拟定位，再开启真实后台定位', 'SIMULATION_ACTIVE');
    if (global.document && global.document.visibilityState === 'hidden') throw error('请在应用可见时开启后台定位', 'APP_NOT_VISIBLE');
    const points = pointsPayload();
    if (!points.length) throw error('请先生成或载入打卡地点', 'NO_POINTS');
    const result = await request('start', { points, dwellMs: 20000 }, 180000);
    const next = applyStatus(result);
    await drainVisits();
    return next;
  }
  async function stop() { return applyStatus(await request('stop')); }
  async function syncPoints() {
    if (!available() || !state.running) return;
    await request('syncPoints', { points: pointsPayload() });
  }
  async function openSettings() { return applyStatus(await request('openSettings')); }
  function reportError(err) { state.lastError = err.message || String(err); emit(); }
  async function resume() {
    try { await refresh(); await drainVisits(); } catch (err) { reportError(err); }
  }
  function init(options = {}) {
    callback = typeof options.onLocation === 'function' ? options.onLocation : null;
    if (initialized) return;
    initialized = true;
    if (global.document) global.document.addEventListener('visibilitychange', () => {
      if (global.document.visibilityState === 'visible') resume();
    });
    resume();
  }
  if (global.addEventListener) global.addEventListener('youjian:native', receive);
  global.BackgroundTracking = { available, init, refresh, start, stop, syncPoints, drainVisits, openSettings,
    get state() { return snapshot(); }, subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); } };
})(typeof window !== 'undefined' ? window : globalThis);
