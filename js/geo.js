/* ========== geo.js · WGS-84 定位 / 地理计算 / 模拟定位 ========== */
(function (global) {
  // 所有业务坐标都是 WGS-84；仅地图瓦片显示时显式调用 wgs2gcj。
  const loc = {
    lat: null, lng: null, accuracy: null, ts: 0,
    simulating: false, watchId: null, lastError: null
  };
  // 与模拟位置分开保存，退出模拟时绝不遗留模拟坐标。
  let realPosition = null;
  const nav = global.navigator;
  const supported = !!(nav && nav.geolocation);

  function isValidCoordinate(point) {
    return !!point && Number.isFinite(point.lat) && Number.isFinite(point.lng) &&
      point.lat >= -90 && point.lat <= 90 && point.lng >= -180 && point.lng <= 180;
  }

  // Haversine 距离（米）；没有定位时返回 Infinity，避免 null 被当作 0。
  function distanceMeters(a, b) {
    if (!isValidCoordinate(a) || !isValidCoordinate(b)) return Infinity;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) *
      Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 12742017.6 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
  }

  const A = 6378245.0, EE = 0.00669342162296594323;
  function outOfChina(lat, lng) {
    return !(lng > 73.66 && lng < 135.05 && lat > 3.86 && lat < 53.55);
  }
  function transformLat(x, y) {
    let ret = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += (20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2 / 3;
    ret += (20 * Math.sin(y * Math.PI) + 40 * Math.sin(y / 3 * Math.PI)) * 2 / 3;
    ret += (160 * Math.sin(y / 12 * Math.PI) + 320 * Math.sin(y * Math.PI / 30)) * 2 / 3;
    return ret;
  }
  function transformLng(x, y) {
    let ret = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += (20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2 / 3;
    ret += (20 * Math.sin(x * Math.PI) + 40 * Math.sin(x / 3 * Math.PI)) * 2 / 3;
    ret += (150 * Math.sin(x / 12 * Math.PI) + 300 * Math.sin(x / 30 * Math.PI)) * 2 / 3;
    return ret;
  }
  // 纯显示转换：不会修改参数、loc、POI 或持久化数据。
  function gcjDelta(lat, lng) {
    let dLat = transformLat(lng - 105, lat - 35);
    let dLng = transformLng(lng - 105, lat - 35);
    const radLat = lat / 180 * Math.PI;
    let magic = Math.sin(radLat);
    magic = 1 - EE * magic * magic;
    const sqrtMagic = Math.sqrt(magic);
    dLat = dLat * 180 / ((A * (1 - EE)) / (magic * sqrtMagic) * Math.PI);
    dLng = dLng * 180 / (A / sqrtMagic * Math.cos(radLat) * Math.PI);
    return { dLat, dLng };
  }
  function wgs2gcj(lat, lng) {
    if (!isValidCoordinate({ lat, lng })) throw new RangeError('无效的 WGS-84 坐标');
    if (outOfChina(lat, lng)) return { lat, lng };
    const d = gcjDelta(lat, lng);
    return { lat: lat + d.dLat, lng: lng + d.dLng };
  }
  // GCJ-02 → WGS-84(迭代反解，精度 ~0.1m 内)。用于把拖动中的 GCJ 坐标还原为 WGS-84 存储。
  function gcj2wgs(lat, lng) {
    if (!isValidCoordinate({ lat, lng })) throw new RangeError('无效的 GCJ-02 坐标');
    if (outOfChina(lat, lng)) return { lat, lng };
    let wgs = { lat, lng };
    for (let i = 0; i < 3; i++) {
      const d = gcjDelta(wgs.lat, wgs.lng);
      wgs = { lat: lat - d.dLat, lng: lng - d.dLng };
    }
    return wgs;
  }

  function recordPosition(pos) {
    const next = {
      lat: pos.coords.latitude, lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy, ts: pos.timestamp || Date.now()
    };
    if (!isValidCoordinate(next) || !Number.isFinite(next.accuracy) || next.accuracy < 0 ||
        !Number.isFinite(next.ts) || next.ts > Date.now() + 10000 || Date.now() - next.ts > 120000) {
      throw new Error('定位服务返回了无效或过期的位置，请重新定位');
    }
    if (realPosition && next.ts < realPosition.ts) return loc;
    realPosition = next;
    loc.lastError = null;
    if (!loc.simulating) Object.assign(loc, next);
    return loc;
  }

  function acceptExternalPosition(position) {
    if (!position) throw new Error('原生定位为空');
    return recordPosition({ coords: { latitude: position.lat, longitude: position.lng,
      accuracy: position.accuracy }, timestamp: position.ts });
  }
  function isFresh(position = loc, maxAgeMs = 120000) {
    return isValidCoordinate(position) && Number.isFinite(position.ts) &&
      Date.now() - position.ts <= maxAgeMs && position.ts <= Date.now() + 10000;
  }
  function stopWatch() {
    if (loc.watchId != null && supported) nav.geolocation.clearWatch(loc.watchId);
    loc.watchId = null;
  }

  function getPosition(opts = {}) {
    return new Promise((resolve, reject) => {
      if (!supported) { reject(new Error('浏览器不支持定位')); return; }
      nav.geolocation.getCurrentPosition(
        pos => {
          try { resolve(recordPosition(pos)); }
          catch (err) { loc.lastError = err; reject(err); }
        },
        err => { loc.lastError = err; reject(err); },
        Object.assign({ enableHighAccuracy: true, timeout: 12000, maximumAge: 3000 }, opts)
      );
    });
  }

  function watch(cb) {
    if (!supported) return null;
    if (loc.watchId != null) nav.geolocation.clearWatch(loc.watchId);
    loc.watchId = nav.geolocation.watchPosition(
      pos => {
        try { recordPosition(pos); }
        catch (err) { loc.lastError = err; if (cb) cb(null, err); return; }
        if (cb) cb(loc, null);
      },
      err => { loc.lastError = err; if (cb) cb(null, err); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 2000 }
    );
    return loc.watchId;
  }

  // 模拟输入同样为 WGS-84；真实监听继续更新独立快照，不覆盖模拟位置。
  function setSimulated(lat, lng) {
    if (!isValidCoordinate({ lat, lng })) throw new RangeError('无效的模拟坐标');
    Object.assign(loc, { lat, lng, accuracy: 5, ts: Date.now(), simulating: true });
    return loc;
  }
  function clearSimulated() {
    Object.assign(loc, realPosition || { lat: null, lng: null, accuracy: null, ts: 0 });
    loc.simulating = false;
    return loc;
  }

  function humanizeError(err) {
    if (!err) return '';
    switch (err.code) {
      case 1: return '定位权限被拒绝，请在浏览器地址栏或系统设置中允许定位后重试';
      case 2: return '暂时无法获取位置，请到窗边或户外重试';
      case 3: return '定位超时，请重试';
      default: return err.message || '定位失败';
    }
  }
  function fmtDistance(m) {
    if (!Number.isFinite(m) || m < 0) return '距离未知';
    if (m < 1000) return Math.round(m) + ' 米';
    return (m / 1000).toFixed(m < 10000 ? 2 : 1) + ' 公里';
  }

  const api = {
    loc, supported, isValidCoordinate, distanceMeters, getPosition, watch, stopWatch,
    acceptExternalPosition, isFresh,
    wgs2gcj, gcj2wgs,
    setSimulated, clearSimulated, humanizeError, fmtDistance
  };
  global.Geo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
