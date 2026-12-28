/* 网络自测（离线 mock + 本机临时服务器）：node tests/test_network.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { createHash } = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const CENTER = { lat: 31.2335, lng: 121.4737 };
const CACHE_KEY = 'youjian_poi_cache_v3';
const SIX_HOURS = 6 * 60 * 60 * 1000, DAY = 24 * 60 * 60 * 1000;
let checks = 0;
function check(label) { checks++; console.log('PASS', label); }
const plain = value => JSON.parse(JSON.stringify(value));
const diskName = space => createHash('sha256').update(space).digest('hex') + '.json';
const jsonResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status,
  json: async () => body, text: async () => JSON.stringify(body) });

function fixtureElement(id, sector = 0, distance = 500, extra = {}) {
  const angle = sector * Math.PI / 4;
  return {
    type: 'node', id,
    lat: CENTER.lat + Math.cos(angle) * distance / 110540,
    lon: CENTER.lng + Math.sin(angle) * distance / (111320 * Math.cos(CENTER.lat * Math.PI / 180)),
    tags: { name: '地点' + id, amenity: 'cafe' }, ...extra
  };
}
function createPoi(fetchImpl, options = {}) {
  const store = options.store || new Map();
  let now = options.now ?? Date.now();
  class TestDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const sandbox = {
    console, AbortController, URL, URLSearchParams, Date: TestDate,
    setTimeout: options.setTimeout || setTimeout, clearTimeout,
    fetch: fetchImpl,
    location: { href: 'http://127.0.0.1:8090/index.html' },
    navigator: {},
    localStorage: {
      getItem: key => store.get(key) || null,
      setItem: (key, value) => { store.set(key, String(value)); },
      removeItem: key => store.delete(key)
    }
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const name of ['js/geo.js', 'js/poi.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, name), 'utf8'), ctx, { filename: name });
  }
  return { POI: sandbox.POI, sandbox, store, now: () => now, advance: amount => { now += amount; } };
}

async function testPoi() {
  const elements = [];
  for (let sector = 0; sector < 8; sector++) {
    for (let layer = 0; layer < 4; layer++) elements.push(fixtureElement(1 + sector * 4 + layer, sector, 300 + layer * 400));
  }
  elements[0].tags = { name: 'English Cafe', 'name:zh': '中文咖啡馆', amenity: 'cafe' };
  elements.push({ type: 'way', id: 100, center: { lat: elements[0].lat + 0.00002, lon: elements[0].lon }, tags: { name: 'English Cafe', amenity: 'cafe' } });
  elements.push({ type: 'relation', id: 101, center: { lat: elements[0].lat, lon: elements[0].lon }, tags: { 'name:zh': '中文咖啡馆', amenity: 'cafe' } });
  elements.push(fixtureElement(110, 0, 1000, { tags: { name: '不应该出现的银行', amenity: 'bank' } }));
  elements.push(fixtureElement(111, 0, 1000, { tags: { amenity: 'cafe' } }));
  elements.push(fixtureElement(112, 0, 5));
  elements.push(fixtureElement(113, 0, 3000));
  const calls = [], phases = [];
  const ctx = createPoi(async (url, init) => { calls.push({ url, init }); return jsonResponse({ elements }); });
  const points = await ctx.POI.loadAround(CENTER, 24, { onProgress: p => phases.push(p.phase), token: 'must-not-leak-to-overpass' });
  assert.equal(calls.length, 1, '成功后只请求一轮');
  assert.equal(points.length, 24);
  assert.equal(new Set(points.map(p => p.id)).size, points.length);
  assert.equal(new Set(points.map(p => ctx.POI.sectorOf(CENTER, p))).size, 8);
  assert.equal(ctx.POI.toPoint(elements[0], CENTER).name, '中文咖啡馆');
  assert.ok(points.some(p => p.id === 'osm-node-112'), '定位旁的真实地点应保留');
  assert.ok(points.every(p => p.cat === '咖啡' && p.coordinateSystem === 'WGS84' && p.real && !('dist' in p)));
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, undefined);
  const query = new URLSearchParams(calls[0].init.body).get('data');
  assert.ok(query.includes('(around:5000,31.233500,121.473700)'));
  assert.ok(query.includes('name:zh') && query.includes('out center;'));
  assert.ok(query.indexOf('["amenity"') < query.indexOf('[~"^(name|name:zh)$"'), '类别过滤必须排在名称正则前');
  assert.equal((query.match(/nwr/g) || []).length, 6);
  assert.equal((query.match(/\[~"\^\(name\|name:zh\)\$"/g) || []).length, 6);
  assert.ok(!query.includes('around:3200') && !query.includes('around:4800'));
  const meta = plain(ctx.POI.lastResult);
  for (const key of ['source', 'count', 'center', 'radius', 'fetchedAt', 'cacheAgeMs', 'stale', 'partial', 'warnings', 'endpoint', 'attempts', 'empty']) assert.ok(key in meta, key);
  assert.equal(meta.source, 'overpass');
  assert.equal(meta.count, 24);
  assert.equal(meta.radius, 5000);
  assert.equal(meta.stale, false);
  assert.equal(meta.partial, false);
  assert.equal(meta.empty, false);
  assert.equal(meta.attempts[0].status, 'ok');
  assert.deepEqual(phases, ['request', 'complete']);
  check('POI 单轮命名查询、中文优先、跨元素去重、8 扇区与完整元数据');

  points[0].name = '被调用方改写';
  const more = await ctx.POI.loadAround({ lat: CENTER.lat + 0.001, lng: CENTER.lng }, 64);
  assert.equal(calls.length, 1);
  assert.equal(more.length, 34, '缓存采样前的完整去重结果（5km 半径包含 3km 处地点与定位旁地点）');
  assert.ok(more.some(p => p.name === '中文咖啡馆'));
  assert.equal(more.filter(p => p.name === '中文咖啡馆').length, 1);
  assert.ok(more.every(p => p.name !== '被调用方改写'));
  assert.equal(ctx.POI.lastResult.source, 'cache');
  assert.equal(ctx.POI.lastResult.attempts.length, 0);
  assert.equal(ctx.POI.lastResult.stale, false);
  assert.equal(ctx.POI.lastResult.cacheAgeMs, 0);
  const reloaded = createPoi(async () => { throw new Error('不应联网'); }, { store: ctx.store, now: ctx.now() });
  assert.equal((await reloaded.POI.loadAround(CENTER)).length, 34);
  assert.equal(reloaded.POI.lastResult.source, 'cache');
  await ctx.POI.loadAround({ lat: CENTER.lat + 0.006, lng: CENTER.lng });
  assert.equal(calls.length, 2, '超出 500m 不复用缓存');
  check('POI 500m 近邻缓存、刷新后持久缓存和采样隔离');

  const stale = createPoi(async () => jsonResponse({ elements: [fixtureElement(1)] }));
  await stale.POI.loadAround(CENTER);
  stale.advance(SIX_HOURS - 1);
  stale.sandbox.fetch = async () => { throw new Error('网络断开'); };
  assert.equal((await stale.POI.loadAround(CENTER)).length, 1);
  assert.equal(stale.POI.lastResult.attempts.length, 0);
  const forced = await stale.POI.loadAround(CENTER, 64, { force: true });
  assert.equal(forced.length, 1);
  assert.equal(stale.POI.lastResult.stale, true);
  assert.equal(stale.POI.lastResult.attempts.length, 3, 'force 跳过新鲜缓存后按三个节点尝试');
  stale.advance(DAY);
  assert.equal((await stale.POI.loadAround(CENTER)).length, 1);
  assert.equal(stale.POI.lastResult.source, 'cache');
  assert.ok(stale.POI.lastResult.cacheAgeMs > SIX_HOURS);
  stale.advance(7 * DAY);
  await assert.rejects(stale.POI.loadAround(CENTER), /附近地点加载失败/);
  assert.equal(stale.POI.lastResult.source, 'overpass');
  assert.equal(stale.POI.lastResult.attempts.length, 3);
  check('POI 6h TTL、force、七天内失败降级及过期后抛错');

  const empty = createPoi(async () => jsonResponse({ elements: [] }));
  assert.deepEqual(plain(await empty.POI.loadAround(CENTER)), []);
  assert.equal(empty.POI.lastResult.empty, true);
  assert.equal(empty.POI.lastResult.count, 0);
  assert.equal(empty.POI.lastResult.source, 'overpass');
  empty.sandbox.fetch = async () => { throw new Error('offline'); };
  assert.deepEqual(plain(await empty.POI.loadAround(CENTER, 64, { force: true })), []);
  assert.equal(empty.POI.lastResult.source, 'cache');
  assert.equal(empty.POI.lastResult.empty, true);
  assert.equal(empty.POI.lastResult.stale, true);
  const failure = createPoi(async () => jsonResponse({ error: 'not elements' }));
  await assert.rejects(failure.POI.loadAround(CENTER), /无效的 JSON 结构/);
  assert.equal(failure.POI.lastResult.empty, false);
  assert.equal(failure.POI.lastResult.attempts.length, 3);
  check('POI 合法空结果与缓存空结果正常返回，错误结构不可伪装为空');

  let attempt = 0;
  const retry = createPoi(async () => {
    attempt++;
    if (attempt === 1) return jsonResponse({}, 429);
    if (attempt === 2) return jsonResponse({ elements: [{ type: 'node', id: 2, lat: '31', lon: 121 }] });
    return jsonResponse({ elements: [fixtureElement(3)], remark: 'runtime error: partial data' });
  });
  assert.equal((await retry.POI.loadAround(CENTER, 64, { onProgress() { throw new Error('UI error'); } })).length, 1);
  assert.equal(retry.POI.lastResult.attempts.length, 3);
  assert.equal(retry.POI.lastResult.attempts[0].httpStatus, 429);
  assert.equal(retry.POI.lastResult.partial, true);
  assert.ok(retry.POI.lastResult.warnings.some(w => w.includes('partial')));
  const remarkEmpty = createPoi(async () => jsonResponse({ elements: [], remark: 'runtime error: timeout' }));
  await assert.rejects(remarkEmpty.POI.loadAround(CENTER), /未完成/);
  check('POI HTTP/结构错误节点切换、部分结果警告及错误空响应');

  const timerDelays = [], signals = [];
  const hangingBody = createPoi(async (url, init) => {
    signals.push(init.signal);
    return { ok: true, status: 200, json: () => new Promise(() => {}) };
  }, { setTimeout: (fn, delay) => { timerDelays.push(delay); return setTimeout(fn, 2); } });
  await assert.rejects(hangingBody.POI.loadAround(CENTER), /超时/);
  assert.equal(signals.length, 3);
  assert.ok(signals.every(s => s.aborted));
  assert.ok(timerDelays.every(d => d <= 8000));
  // 假定时器以 2ms 触发、不会消耗真实预算；真实情况下三节点共用 26s 总预算，每节点最多 8s。
  assert.ok(timerDelays.reduce((a, b) => a + b, 0) <= 24000);
  assert.ok(hangingBody.POI.lastResult.attempts.every(a => a.status === 'timeout'));
  check('POI 响应体总超时、abort 与最多三个节点');

  const proxyCalls = [];
  const proxied = createPoi(async (url, init) => { proxyCalls.push({ url, init }); return jsonResponse({ elements: [] }); });
  await proxied.POI.loadAround(CENTER, 64, { proxyUrl: 'https://cloud.example/api/v1/poi', token: 'private-token' });
  assert.equal(proxyCalls[0].url, 'https://cloud.example/api/v1/poi');
  assert.equal(proxyCalls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(proxyCalls[0].init.headers.Authorization, 'Bearer private-token');
  assert.deepEqual(JSON.parse(proxyCalls[0].init.body), { ...CENTER, radius: 5000 });
  assert.equal(proxyCalls[0].init.redirect, 'error');
  assert.equal(proxied.POI.lastResult.source, 'proxy');
  const proxyFailureCalls = [];
  const proxyFailure = createPoi(async url => { proxyFailureCalls.push(url); return jsonResponse({}, 503); });
  await assert.rejects(proxyFailure.POI.loadAround(CENTER, 64, { proxyUrl: '/api/v1/poi' }), /HTTP 503/);
  assert.deepEqual(proxyFailureCalls, ['http://127.0.0.1:8090/api/v1/poi']);
  await assert.rejects(proxyFailure.POI.loadAround(CENTER, 64, { proxyUrl: 'file:///tmp/a' }), /固定 HTTP/);
  await assert.rejects(proxyFailure.POI.loadAround({ lat: null, lng: 1 }), /有效/);
  await assert.rejects(proxyFailure.POI.loadAround(CENTER, -1), /max/);
  check('POI 固定 JSON POST 代理、可选 Bearer、默认禁止代理失败后直连');

  const fallbackCalls = [], fallbackToken = 'poi-test-access';
  const fallback = createPoi(async (url, init) => {
    fallbackCalls.push({ url, init });
    if (url.includes('/api/v1/poi')) return jsonResponse({ error: { code: 'POI_UNAVAILABLE', message: '地点服务暂时不可用',
      details: [{ endpoint: 'https://overpass.private.coffee/api/interpreter', status: 'timeout', error: 'upstream timed out' }] } }, 502);
    return jsonResponse({ elements: [fixtureElement(901)] });
  });
  assert.equal((await fallback.POI.loadAround(CENTER, 64, { proxyUrl: 'https://cloud.example/api/v1/poi', token: fallbackToken, fallbackDirect: true })).length, 1);
  assert.equal(fallback.POI.lastResult.source, 'overpass');
  assert.equal(fallbackCalls.length, 2);
  assert.match(fallbackCalls[0].url, /cloud\.example/);
  assert.equal(fallbackCalls[0].init.headers.Authorization, 'Bearer ' + fallbackToken);
  assert.equal(fallbackCalls[1].url, 'https://overpass.private.coffee/api/interpreter');
  assert.equal(fallbackCalls[1].init.headers.Authorization, undefined, '代理密钥不得发送给公共节点');
  assert.equal(fallback.POI.lastResult.attempts[0].httpStatus, 502);
  check('代理 502 后显式直连成功且 Bearer 不泄漏');

  const doubleFailure = createPoi(async (url, init) => url.includes('/api/v1/poi')
    ? jsonResponse({ error: { message: '地点服务暂时不可用', details: [{ endpoint: 'https://overpass.private.coffee/api/interpreter', status: 'timeout', error: 'upstream timed out' }] } }, 502)
    : jsonResponse({ error: { message: 'public endpoint unavailable' } }, 503));
  await assert.rejects(doubleFailure.POI.loadAround(CENTER, 64, { proxyUrl: 'https://cloud.example/api/v1/poi', token: fallbackToken, fallbackDirect: true }),
    err => /两级失败|直连公共节点也失败/.test(err.message) && /overpass\.private\.coffee/.test(err.message) && /upstream timed out/.test(err.message));
  assert.equal(doubleFailure.POI.lastResult.attempts.length, 4, '代理一次加三个公共节点');
  check('代理与三个公共节点均失败时保留两级原因和服务端上游明细');

  const gatewayFailure = createPoi(async () => ({ ok: false, status: 502, text: async () => '<html>gateway failure</html>' }));
  await assert.rejects(gatewayFailure.POI.loadAround(CENTER), /网关返回非 JSON 错误页/);
  check('识别非 JSON 网关 502');

  // Overpass 过载时的典型形态：HTTP 200 + OSM3S HTML 错误页。不能把 "Unexpected token '<'" 当最终错误。
  const html200 = createPoi(async () => ({ ok: true, status: 200, text: async () =>
    '<html><body><strong style="color:#FF0000">Error</strong>: runtime error: open64: …</body></html>' }));
  await assert.rejects(html200.POI.loadAround(CENTER), /HTML 错误页而非 JSON/);
  assert.ok(html200.POI.lastResult.attempts.every(a => a.status === 'error' && /HTML 错误页/.test(a.error)));
  assert.equal(html200.POI.lastResult.attempts.length, 3);
  check('识别 HTTP 200 的 Overpass HTML 错误页（不把 SyntaxError 当结果）');

  const brokenStore = new Map([[CACHE_KEY, '{broken']]);
  const storageFailure = createPoi(async () => jsonResponse({ elements: [fixtureElement(4)] }), { store: brokenStore });
  storageFailure.sandbox.localStorage.setItem = () => { throw new Error('quota'); };
  assert.equal((await storageFailure.POI.loadAround(CENTER)).length, 1);
  assert.ok(storageFailure.POI.lastResult.warnings.some(w => w.includes('缓存无法写入')));
  assert.equal((await storageFailure.POI.loadAround(CENTER)).length, 1);
  assert.equal(storageFailure.POI.lastResult.source, 'cache');
  check('POI 损坏/不可写 localStorage 不阻止网络或内存缓存');
}

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return 'http://127.0.0.1:' + server.address().port;
}
async function close(server) {
  if (!server.listening) return;
  await new Promise((resolve, reject) => {
    server.close(err => err ? reject(err) : resolve());
    server.closeAllConnections();
  });
}

async function testServer() {
  const { createCloudServer } = await import(pathToFileURL(path.join(ROOT, 'tools/cloud-server.mjs')).href);
  assert.equal(typeof createCloudServer, 'function');
  assert.throws(() => createCloudServer({ token: '' }), /CLOUD_TOKEN/);
  assert.throws(() => createCloudServer({ token: 'x', allowedOrigins: ['*'] }), /ALLOWED_ORIGINS/);
  assert.throws(() => createCloudServer({ token: 'x', allowedOrigins: ['https://example.com/path'] }), /ALLOWED_ORIGINS/);
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'youjian-network-test-'));
  const servers = [];
  const upstreamCalls = [];
  let upstreamMode = 'ok';
  const server = createCloudServer({ token: 'test-secret', dataDir,
    allowedOrigins: ['http://localhost:8090', 'http://127.0.0.1:8090'],
    fetch: async (url, init) => {
      upstreamCalls.push({ url, init });
      if (upstreamMode === 'fail') return jsonResponse({}, 503);
      if (upstreamMode === 'malformed') return new Response(JSON.stringify({ message: 'wrong shape' }));
      if (upstreamMode === 'retry' && upstreamCalls.length === 1) return jsonResponse({}, 429);
      if (upstreamMode === 'html200') return new Response('<?xml version="1.0"?><html><body><strong>Error</strong>: runtime error</body></html>', { headers: { 'content-type': 'text/html' } });
      if (upstreamMode === 'partial') return new Response(JSON.stringify({ elements: [fixtureElement(1)], remark: 'partial warning' }));
      return new Response(JSON.stringify({ elements: [] }), { headers: { 'content-type': 'application/json' } });
    }
  });
  assert.equal(server.listening, false, 'import 和工厂都不能隐式监听');
  servers.push(server);
  try {
    const base = await listen(server);
    async function request(url, init = {}, expected = 200) {
      const response = await fetch(base + url, { ...init, headers: { Authorization: 'Bearer test-secret', ...init.headers } });
      const text = await response.text();
      assert.equal(response.status, expected, url + ': ' + text.slice(0, 300));
      assert.equal(response.headers.get('cache-control'), 'no-store');
      if (expected === 204) return { response, body: null };
      assert.ok(response.headers.get('content-type').startsWith('application/json'));
      const body = JSON.parse(text);
      if (expected >= 400) assert.ok(body.error?.code && body.error?.message);
      return { response, body };
    }
    await request('/api/v1/health', { headers: { Authorization: '' } }, 401);
    await request('/api/v1/health', { headers: { Authorization: 'Bearer wrong' } }, 401);
    const health = await request('/api/v1/health', { headers: { Origin: 'http://localhost:8090' } });
    assert.equal(health.body.ok, true);
    assert.equal(health.response.headers.get('access-control-allow-origin'), 'http://localhost:8090');
    await request('/api/v1/health', { headers: { Origin: 'https://untrusted.example' } }, 403);
    await request('/api/v1/health', { method: 'POST' }, 405);
    await request('/api/v1/unknown', {}, 404);
    const preflight = await request('/api/v1/backups/test', { method: 'OPTIONS', headers: {
      Authorization: '', Origin: 'http://127.0.0.1:8090', 'Access-Control-Request-Method': 'PUT',
      'Access-Control-Request-Headers': 'authorization,content-type'
    } }, 204);
    assert.equal(preflight.response.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8090');
    assert.ok(preflight.response.headers.get('access-control-allow-methods').includes('PUT'));
    assert.notEqual(preflight.response.headers.get('access-control-allow-origin'), '*');
    await request('/api/v1/health', { method: 'OPTIONS', headers: { Origin: 'http://localhost:8090', 'Access-Control-Request-Method': 'DELETE' } }, 405);
    await request('/api/v1/health', { method: 'OPTIONS', headers: { Origin: 'http://localhost:8090', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-open-url' } }, 403);
    check('云端导出不监听、必填 token、Bearer 鉴权、固定 CORS 预检和 JSON/no-store 错误');

    const createdAt = new Date().toISOString();
    const envelope = { format: 'youjian-backup', version: 1, createdAt,
      state: { version: 4, points: 80, pointsDB: [{ id: 'mine', name: '自定义地点' }] },
      media: [{ id: 'photo-1', kind: 'photo', mime: 'image/png', dataUrl: 'data:image/png;base64,aGVsbG8=', createdAt: Date.now() }]
    };
    const put = body => ({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    await request('/api/v1/backups/main', {}, 404);
    const saved = await request('/api/v1/backups/main', put(envelope));
    assert.equal(saved.body.space, 'main');
    assert.deepEqual((await request('/api/v1/backups/main')).body, envelope);
    assert.deepEqual(JSON.parse(await fsp.readFile(path.join(dataDir, diskName('main')), 'utf8')), envelope);
    assert.deepEqual(await fsp.readdir(dataDir), [diskName('main')]);
    const other = { ...envelope, state: { points: 999 } };
    await request('/api/v1/backups/other-space_1', put(other));
    assert.deepEqual((await request('/api/v1/backups/main')).body, envelope);
    assert.deepEqual((await request('/api/v1/backups/other-space_1')).body, other);
    await Promise.all(Array.from({ length: 6 }, (_, n) => request('/api/v1/backups/main', put({ ...envelope, state: { sequence: n } }))));
    const concurrent = (await request('/api/v1/backups/main')).body;
    assert.ok(Number.isInteger(concurrent.state.sequence));
    assert.deepEqual((await fsp.readdir(dataDir)).sort(), [diskName('main'), diskName('other-space_1')].sort());
    check('云端备份 envelope 往返、空间隔离、覆盖及并发原子写入无残留');
    for (const space of ['CON', 'nul', 'MAIN']) {
      await request('/api/v1/backups/' + space, put({ ...envelope, state: { space } }));
      assert.deepEqual((await request('/api/v1/backups/' + space)).body.state, { space });
    }
    assert.ok(Number.isInteger((await request('/api/v1/backups/main')).body.state.sequence));
    check('云端空间摘要文件名支持 Windows 保留词并隔离大小写空间');
    const photoEnvelope = { ...envelope, media: [{ ...envelope.media[0],
      dataUrl: 'data:image/png;base64,' + 'a'.repeat(700000), createdAt }] };
    await request('/api/v1/backups/photo-limit', put(photoEnvelope));
    assert.deepEqual((await request('/api/v1/backups/photo-limit')).body, photoEnvelope);
    check('云端 700000 字符照片 base64 与 ISO/数字媒体时间戳兼容');

    for (const invalid of ['%2e%2e%2fsecret', 'a%2fb', '%5csecret', 'a.b', 'a'.repeat(65), '']) {
      await request('/api/v1/backups/' + invalid, {}, 400);
    }
    await request('/api/v1/backups/bad', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{broken' }, 400);
    await request('/api/v1/backups/bad', { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: '{}' }, 415);
    for (const invalid of [{ ...envelope, format: 'wrong' }, { ...envelope, version: 2 },
      { ...envelope, createdAt: 'yesterday' }, { ...envelope, state: [] }, { ...envelope, media: {} },
      { ...envelope, media: [{ ...envelope.media[0], dataUrl: 'https://untrusted.example/file' }] },
      { ...envelope, media: [{ ...envelope.media[0], dataUrl: 'data:image/png;base64,%%%bad' }] },
      { ...envelope, media: [envelope.media[0], envelope.media[0]] }]) {
      await request('/api/v1/backups/bad', put(invalid), 400);
    }
    await request('/api/v1/backups/bad', {}, 404);
    const large = { ...envelope, media: [], state: { content: 'x'.repeat(30 * 1024 * 1024) } };
    await request('/api/v1/backups/too-large', put(large), 413);
    assert.equal((await fsp.readdir(dataDir)).includes(diskName('too-large')), false);
    check('云端空间 ID、JSON/schema/media 校验和 30MB 大小限制');

    const post = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    await request('/api/v1/poi', { ...post({ ...CENTER, radius: 2200 }), headers: { 'Content-Type': 'application/json', Authorization: '' } }, 401);
    for (const body of [{ ...CENTER, radius: 5001 }, { ...CENTER, radius: 0 }, { ...CENTER, radius: -1 },
      { lat: '31.2', lng: 121, radius: 2200 }, { lat: 91, lng: 121, radius: 1000 },
      { ...CENTER }, { ...CENTER, radius: 2200, query: 'out;' },
      { ...CENTER, radius: 2200, url: 'http://127.0.0.1/private' }, { url: 'https://example.com' }]) {
      await request('/api/v1/poi', post(body), 400);
    }
    assert.equal(upstreamCalls.length, 0, '无效入参不允许向上游发请求');
    const poi = await request('/api/v1/poi', post({ ...CENTER, radius: 2200 }));
    assert.deepEqual(poi.body.elements, []);
    assert.equal(upstreamCalls.length, 1);
    assert.equal(upstreamCalls[0].url, 'https://overpass.private.coffee/api/interpreter');
    assert.equal(upstreamCalls[0].init.headers.Authorization, undefined);
    assert.equal(upstreamCalls[0].init.headers.Accept, 'application/json');
    assert.match(upstreamCalls[0].init.headers['User-Agent'], /^Youjian-POI\/1\.0 /);
    assert.equal(upstreamCalls[0].init.redirect, 'error');
    const fixedQuery = new URLSearchParams(upstreamCalls[0].init.body).get('data');
    assert.ok(fixedQuery.includes('name:zh') && fixedQuery.includes('(around:2200,31.233500,121.473700)'));
    assert.ok(fixedQuery.includes('out center;') && !fixedQuery.includes('private'));
    upstreamCalls.length = 0;
    upstreamMode = 'retry';
    const retried = await request('/api/v1/poi', post({ ...CENTER, radius: 5000 }));
    assert.equal(upstreamCalls.length, 2);
    assert.equal(retried.body.attempts.length, 2);
    assert.equal(retried.body.partial, false);
    upstreamMode = 'partial';
    const partial = await request('/api/v1/poi', post({ ...CENTER, radius: 2200 }));
    assert.equal(partial.body.partial, true);
    assert.ok(partial.body.warnings.includes('partial warning'));
    upstreamMode = 'malformed';
    await request('/api/v1/poi', post({ ...CENTER, radius: 2200 }), 502);
    upstreamMode = 'html200';
    const htmlUpstream = await request('/api/v1/poi', post({ ...CENTER, radius: 2200 }), 502);
    assert.ok(htmlUpstream.body.error.details.some(a => /HTML 错误页/.test(a.error || '')));
    upstreamMode = 'fail';
    upstreamCalls.length = 0;
    const unavailable = await request('/api/v1/poi', post({ ...CENTER, radius: 2200 }), 502);
    assert.equal(upstreamCalls.length, 3);
    assert.equal(unavailable.body.error.details.length, 3);
    assert.ok(upstreamCalls.every(call => call.init.headers.Accept === 'application/json' && call.init.headers['User-Agent']));
    assert.deepEqual(upstreamCalls.map(call => call.url), [
      'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter',
      'https://overpass-api.de/api/interpreter'
    ]);
    check('云端 POI 限额、固定查询、明确请求头、三节点顺序与完整失败明细');

    upstreamMode = 'ok';
    const integrated = createPoi(fetch);
    const integratedPoints = await integrated.POI.loadAround(CENTER, 64, { proxyUrl: base + '/api/v1/poi', token: 'test-secret' });
    assert.deepEqual(plain(integratedPoints), []);
    assert.equal(integrated.POI.lastResult.source, 'proxy');
    assert.equal(integrated.POI.lastResult.empty, true);
    check('POI 浏览器模块到真实本机云端接口的固定代理端到端');

    const persistedServer = createCloudServer({ token: 'test-secret', dataDir, fetch: async () => jsonResponse({ elements: [] }) });
    servers.push(persistedServer);
    const persistedBase = await listen(persistedServer);
    const persisted = await fetch(persistedBase + '/api/v1/backups/other-space_1', { headers: { Authorization: 'Bearer test-secret', Origin: 'http://127.0.0.1:8090' } });
    assert.equal(persisted.status, 200);
    assert.equal(persisted.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8090');
    assert.deepEqual(await persisted.json(), other);
    check('云端重新创建后备份持久化与默认本地 CORS 来源');
  } finally {
    for (const item of servers) await close(item);
    // 仅清理由本测试 mkdtemp 创建、且仍位于操作系统临时目录内的确切路径。
    assert.equal(path.dirname(dataDir), path.resolve(os.tmpdir()));
    assert.ok(path.basename(dataDir).startsWith('youjian-network-test-'));
    await fsp.rm(dataDir, { recursive: true, force: true });
  }
}

(async () => {
  await testPoi();
  await testServer();
  console.log(`ALL NETWORK TESTS PASSED: ${checks} groups (offline mocks + local HTTP; no public network)`);
})().catch(err => { console.error(err); process.exitCode = 1; });
