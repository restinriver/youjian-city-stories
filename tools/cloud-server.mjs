/* 私有云端接口（Node 18+，无依赖）。
 * 启动：CLOUD_TOKEN=... node tools/cloud-server.mjs
 * PORT=8091 HOST=127.0.0.1 ALLOWED_ORIGINS=http://localhost:8090,http://127.0.0.1:8090
 * DATA_DIR 默认 ~/.youjian-cloud。所有业务接口均需 Authorization: Bearer <CLOUD_TOKEN>。
 */
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const MAX_BACKUP_BYTES = 30 * 1024 * 1024;
const MAX_POI_BYTES = 32 * 1024 * 1024;
const DEFAULT_ORIGINS = ['http://localhost:8090', 'http://127.0.0.1:8090'];
const OVERPASS_ENDPOINTS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter'
];
const TOTAL_POI_TIMEOUT = 26000, NODE_POI_TIMEOUT = 8000;
const SPACE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

class HttpError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
}
function isObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function validCoordinate(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}
function isoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}
function exactKeys(value, keys) { return Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)); }

function validateEnvelope(value) {
  if (!isObject(value) || !exactKeys(value, ['format', 'version', 'createdAt', 'state', 'media']) ||
      value.format !== 'youjian-backup' || value.version !== 1 || !isoDate(value.createdAt) ||
      !isObject(value.state) || !Array.isArray(value.media)) {
    throw new HttpError(400, 'INVALID_BACKUP', '备份必须包含 format、version、ISO createdAt、state 对象与 media 数组');
  }
  const ids = new Set();
  for (const item of value.media) {
    if (!isObject(item) || !exactKeys(item, ['id', 'kind', 'mime', 'dataUrl', 'createdAt']) ||
        typeof item.id !== 'string' || !item.id.trim() || item.id.length > 200 || ids.has(item.id) ||
        typeof item.kind !== 'string' || !item.kind.trim() || item.kind.length > 80 ||
        typeof item.mime !== 'string' || !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(item.mime) ||
        typeof item.dataUrl !== 'string' || !item.dataUrl.toLowerCase().startsWith('data:' + item.mime.toLowerCase() + ';base64,') ||
        !(isoDate(item.createdAt) || (Number.isFinite(item.createdAt) && item.createdAt > 0))) {
      throw new HttpError(400, 'INVALID_MEDIA', '媒体必须包含唯一 id、kind、mime、匹配 MIME 的 base64 dataUrl 与 ISO 或正数时间戳 createdAt');
    }
    const data = item.dataUrl.slice(item.dataUrl.indexOf(',') + 1);
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)) {
      throw new HttpError(400, 'INVALID_MEDIA', '媒体 dataUrl 的 base64 数据无效');
    }
    ids.add(item.id);
  }
  return value;
}

function readJson(req, limit) {
  if (!/^application\/json(?:\s*;|\s*$)/i.test(req.headers['content-type'] || '')) {
    req.resume();
    return Promise.reject(new HttpError(415, 'JSON_REQUIRED', 'Content-Type 必须是 application/json'));
  }
  if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity') {
    req.resume();
    return Promise.reject(new HttpError(415, 'ENCODING_NOT_SUPPORTED', '请求体不接受压缩编码'));
  }
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    return Promise.reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', '请求体超过允许大小'));
  }
  return new Promise((resolve, reject) => {
    let size = 0, done = false;
    const chunks = [];
    req.on('data', chunk => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        chunks.length = 0;
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', '请求体超过允许大小'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (_) { reject(new HttpError(400, 'INVALID_JSON', '请求体不是有效的 JSON')); }
    });
    req.on('error', () => {
      if (!done) { done = true; reject(new HttpError(400, 'BODY_READ_FAILED', '请求体读取失败')); }
    });
    req.on('aborted', () => {
      if (!done) { done = true; reject(new HttpError(400, 'BODY_ABORTED', '请求已中断')); }
    });
  });
}

function buildPoiQuery(lat, lng, radius) {
  const around = `(around:${radius},${lat.toFixed(6)},${lng.toFixed(6)})`;
  const named = '[~"^(name|name:zh)$"~"[^[:space:]]"]';
  const selectors = [
    '["amenity"~"^(cafe|fast_food|restaurant|food_court|bar|pub|biergarten|ice_cream|library|cinema|theatre|arts_centre|community_centre|events_venue|planetarium|bus_station|subway_station|ferry_terminal|taxi|marketplace|nightclub|public_bath)$"]',
    '["leisure"~"^(park|garden|playground|dog_park|nature_reserve|recreation_ground|sports_centre|stadium|pitch|track|fitness_centre|swimming_pool|golf_course|water_park)$"]',
    '["shop"]',
    '["tourism"]',
    '["historic"]', '["natural"~"^(wood|water|beach|peak|wetland|grass)$"]'
  ];
  // Put selective category filters first so Overpass narrows candidates before testing names.
  return '[out:json][timeout:7];(' + selectors.map(s => 'nwr' + s + named + around + ';').join('') + ');out center;';
}

function validateOverpass(value) {
  if (!isObject(value) || !Array.isArray(value.elements)) throw new Error('上游返回了无效 JSON 结构');
  for (const el of value.elements) {
    if (!isObject(el) || !/^(node|way|relation)$/.test(el.type) || !Number.isSafeInteger(el.id) || el.id <= 0 ||
        (el.tags !== undefined && (!isObject(el.tags) || Object.values(el.tags).some(v => typeof v !== 'string')))) {
      throw new Error('上游返回了无效地点元素');
    }
    const coords = el.type === 'node' ? el : el.center;
    if (!isObject(coords) || !validCoordinate(coords.lat, coords.lon)) throw new Error('上游返回了无效地点坐标');
  }
  if (value.remark !== undefined && typeof value.remark !== 'string') throw new Error('上游返回了无效状态');
  const remark = value.remark && value.remark.trim();
  if (remark && !value.elements.length) throw new Error('上游查询未完成：' + remark.slice(0, 200));
  return { elements: value.elements, partial: !!remark, warnings: remark ? [remark.slice(0, 300)] : [] };
}

async function parseUpstream(response) {
  if (Number(response.headers?.get('content-length')) > MAX_POI_BYTES) throw new Error('上游响应超过大小限制');
  // 测试可注入最小 fetch mock；真实 Response 使用流读取并限制解压后的字节数。
  if (!response.body || typeof response.body.getReader !== 'function') return validateOverpass(await response.json());
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_POI_BYTES) {
        await reader.cancel();
        throw new Error('上游响应超过大小限制');
      }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  const text = Buffer.concat(chunks).toString('utf8');
  let parsed;
  try { parsed = JSON.parse(text); } catch (err) {
    // Overpass 过载时会以 HTTP 200 返回 HTML 错误页（OSM3S Response）：给出可读原因，别把 SyntaxError 当上游错误。
    if (/^\s*</.test(text)) throw new Error('上游返回了 HTML 错误页而非 JSON（Overpass 节点繁忙或数据源不可用）');
    throw err;
  }
  return validateOverpass(parsed);
}

async function fetchPoi(fetchImpl, lat, lng, radius) {
  const deadline = Date.now() + TOTAL_POI_TIMEOUT;
  const attempts = [], warnings = [];
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const start = Date.now(), ctl = new AbortController();
    const attempt = { endpoint, startedAt: new Date(start).toISOString(), durationMs: 0, status: 'pending' };
    attempts.push(attempt);
    let timer;
    try {
      const data = await Promise.race([
        (async () => {
          const response = await fetchImpl(endpoint, {
            method: 'POST', headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'Accept': 'application/json',
              'User-Agent': 'Youjian-POI/1.0 (OpenStreetMap Overpass query client; https://www.openstreetmap.org/)'
            },
            body: 'data=' + encodeURIComponent(buildPoiQuery(lat, lng, radius)),
            signal: ctl.signal, redirect: 'error'
          });
          if (!response.ok) {
            const err = new Error('上游 HTTP ' + response.status);
            err.httpStatus = response.status;
            throw err;
          }
          return parseUpstream(response);
        })(),
        new Promise((resolve, reject) => {
          timer = setTimeout(() => {
            const err = new Error('上游请求超时');
            err.code = 'TIMEOUT';
            reject(err);
            ctl.abort();
          }, Math.min(NODE_POI_TIMEOUT, remaining));
        })
      ]);
      Object.assign(attempt, { status: 'ok', durationMs: Date.now() - start });
      return { ...data, endpoint, attempts, warnings: [...warnings, ...data.warnings],
        center: { lat, lng }, radius, fetchedAt: new Date().toISOString() };
    } catch (err) {
      Object.assign(attempt, { status: err.code === 'TIMEOUT' ? 'timeout' : 'error', durationMs: Date.now() - start,
        ...(err.httpStatus ? { httpStatus: err.httpStatus } : {}),
        error: String(err.message || err).slice(0, 300) });
      warnings.push(attempt.error);
    } finally { clearTimeout(timer); }
  }
  throw new HttpError(502, 'POI_UNAVAILABLE', '地点服务暂时不可用，请稍后重试', { attempts });
}

async function atomicWrite(target, text) {
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const temporary = target + '.' + randomUUID() + '.tmp';
  let handle;
  try {
    handle = await fs.open(temporary, 'wx', 0o600);
    await handle.writeFile(text, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(temporary, target);
  } finally {
    if (handle) await handle.close().catch(() => {});
    await fs.unlink(temporary).catch(err => { if (err.code !== 'ENOENT') throw err; });
  }
}

function normalizeOrigins(input) {
  const values = Array.isArray(input) ? input : String(input).split(/[,\s]+/).filter(Boolean);
  return new Set(values.map(value => {
    let parsed;
    try { parsed = new URL(value); } catch (_) { throw new Error('ALLOWED_ORIGINS 必须是明确的 HTTP(S) 来源，禁止 *'); }
    if (!/^https?:$/.test(parsed.protocol) || parsed.origin !== value || parsed.username || parsed.password) {
      throw new Error('ALLOWED_ORIGINS 必须是明确的 HTTP(S) 来源，禁止 * 与路径');
    }
    return parsed.origin;
  }));
}

// 工厂仅创建 server，不监听端口；测试可通过 options 注入临时目录及上游 fetch。
export function createCloudServer(options = {}) {
  const token = options.token ?? process.env.CLOUD_TOKEN;
  if (typeof token !== 'string' || !token.trim() || /[\r\n]/.test(token)) throw new Error('CLOUD_TOKEN 必填，且不能包含换行');
  const tokenHash = createHash('sha256').update('Bearer ' + token).digest();
  const allowedOrigins = normalizeOrigins(options.allowedOrigins ?? process.env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS);
  const dataDir = path.resolve(options.dataDir ?? process.env.DATA_DIR ?? path.join(os.homedir(), '.youjian-cloud'));
  const fetchImpl = options.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('需要 Node.js 18 或更新版本（内置 fetch）');
  // 高德轻代理 /_AMapService：securityJsCode 只在服务端拼 jscode；前端只拿 serviceHost。
  const amapBase = options.amapBase ?? process.env.AMAP_BASE ?? 'https://restapi.amap.com';
  const amapKey = options.amapKey ?? process.env.AMAP_WEB_KEY ?? '';
  const amapSecurityJsCode = options.amapSecurityJsCode ?? process.env.AMAP_SECURITY_JS_CODE ?? '';
  async function handleAmapProxy(req, res, pathname) {
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.writeHead(204); res.end(); return;
    }
    if (req.method !== 'GET' && req.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法不允许');
    const path = pathname.slice('/_AMapService'.length) || '/';
    if (!/^\/v\d+\//.test(path)) throw new HttpError(404, 'NOT_FOUND', '接口不存在');
    if (!amapKey) throw new HttpError(500, 'AMAP_KEY_NOT_SET', '服务端未配置 AMAP_WEB_KEY');
    const u = new URL(req.url, 'http://cloud.local');
    const params = u.searchParams;
    params.set('key', amapKey);
    if (amapSecurityJsCode) params.set('jscode', amapSecurityJsCode);
    const target = amapBase.replace(/\/+$/, '') + path + '?' + params.toString();
    const upstream = await fetchImpl(target, { method: 'GET', headers: { Referer: 'https://youjian.local/' } });
    const text = await upstream.text();
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(upstream.status, { 'Content-Length': Buffer.byteLength(text) });
    res.end(text);
  }
  const spaceQueues = new Map();
  function withSpaceLock(space, action) {
    const key = space;
    const previous = spaceQueues.get(key) || Promise.resolve();
    const current = previous.catch(() => {}).then(action);
    spaceQueues.set(key, current);
    return current.finally(() => { if (spaceQueues.get(key) === current) spaceQueues.delete(key); });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Vary', 'Origin');
    function json(status, data) {
      if (res.destroyed || res.writableEnded) return;
      const text = JSON.stringify(data);
      res.writeHead(status, { 'Content-Length': Buffer.byteLength(text) });
      res.end(text);
    }
    try {
      const origin = req.headers.origin;
      if (origin !== undefined) {
        if (!allowedOrigins.has(origin)) throw new HttpError(403, 'ORIGIN_NOT_ALLOWED', '此来源不允许访问');
        res.setHeader('Access-Control-Allow-Origin', origin);
      }
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, 'http://cloud.local').pathname); }
      catch (_) { throw new HttpError(400, 'INVALID_PATH', '请求路径无效'); }
      if (pathname === '/_AMapService' || pathname.startsWith('/_AMapService/')) {
        await handleAmapProxy(req, res, pathname);
        return;
      }
      let route, space;
      if (pathname === '/api/v1/health') route = 'health';
      else if (pathname === '/api/v1/poi') route = 'poi';
      else if (pathname.startsWith('/api/v1/backups/')) {
        space = pathname.slice('/api/v1/backups/'.length);
        if (!SPACE_ID.test(space)) throw new HttpError(400, 'INVALID_SPACE', '空间 ID 需为 1–64 位字母、数字、下划线或连字符，并以字母数字开头');
        route = 'backup';
      }
      const methods = route === 'health' ? ['GET'] : route === 'poi' ? ['POST'] : route === 'backup' ? ['GET', 'PUT'] : [];
      // 浏览器预检不携带 Bearer，只确认已配置来源、固定方法及允许请求头。
      if (req.method === 'OPTIONS') {
        if (!route) throw new HttpError(404, 'NOT_FOUND', '接口不存在');
        if (!origin) throw new HttpError(400, 'INVALID_PREFLIGHT', '预检缺少 Origin');
        if (!methods.includes(req.headers['access-control-request-method'])) throw new HttpError(405, 'METHOD_NOT_ALLOWED', '预检方法不允许');
        const headers = String(req.headers['access-control-request-headers'] || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
        if (headers.some(h => !['authorization', 'content-type'].includes(h))) throw new HttpError(403, 'HEADER_NOT_ALLOWED', '预检请求头不允许');
        res.setHeader('Access-Control-Allow-Methods', methods.join(', '));
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.writeHead(204);
        res.end();
        return;
      }
      const authorization = req.headers.authorization || '';
      if (authorization.length > 4096 || !timingSafeEqual(createHash('sha256').update(authorization).digest(), tokenHash)) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        throw new HttpError(401, 'UNAUTHORIZED', '需要有效的 Bearer token');
      }
      if (!route) throw new HttpError(404, 'NOT_FOUND', '接口不存在');
      if (!methods.includes(req.method)) {
        res.setHeader('Allow', [...methods, 'OPTIONS'].join(', '));
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法不允许');
      }
      if (route === 'health') { json(200, { ok: true, service: 'youjian-cloud', version: 1 }); return; }
      if (route === 'poi') {
        const body = await readJson(req, 1024);
        if (!isObject(body) || !exactKeys(body, ['lat', 'lng', 'radius']) || !validCoordinate(body.lat, body.lng) ||
            !Number.isFinite(body.radius) || body.radius <= 0 || body.radius > 5000) {
          throw new HttpError(400, 'INVALID_POI_REQUEST', '只接受有效的数字 lat、lng 与 0 < radius <= 5000');
        }
        json(200, await fetchPoi(fetchImpl, body.lat, body.lng, body.radius));
        return;
      }
      const target = path.join(dataDir, createHash('sha256').update(space).digest('hex') + '.json');
      if (req.method === 'PUT') {
        const envelope = validateEnvelope(await readJson(req, MAX_BACKUP_BYTES));
        await withSpaceLock(space, () => atomicWrite(target, JSON.stringify(envelope)));
        json(200, { ok: true, space, createdAt: envelope.createdAt });
        return;
      }
      const envelope = await withSpaceLock(space, async () => {
        let text;
        try {
          const stat = await fs.stat(target);
          if (!stat.isFile() || stat.size > MAX_BACKUP_BYTES) throw new Error('备份文件无效');
          text = await fs.readFile(target, 'utf8');
        } catch (err) {
          if (err.code === 'ENOENT') throw new HttpError(404, 'BACKUP_NOT_FOUND', '此空间还没有备份');
          throw err;
        }
        return validateEnvelope(JSON.parse(text));
      });
      json(200, envelope);
    } catch (err) {
      if (err instanceof HttpError) {
        const payload = { code: err.code, message: err.message };
        if (err.details !== undefined) payload.details = err.details.attempts || err.details;
        json(err.status, { error: payload });
      } else json(500, { error: { code: 'INTERNAL_ERROR', message: '服务器无法完成请求' } });
    }
  });
  server.requestTimeout = 45000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  return server;
}

// 被 import 时绝不监听；仅 CLI 主模块使用环境变量启动。
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  try {
    const port = process.env.PORT === undefined ? 8091 : Number(process.env.PORT);
    const host = process.env.HOST || '127.0.0.1';
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须是 1–65535 的整数');
    const server = createCloudServer();
    server.on('error', err => { console.error('云服务启动失败：' + err.message); process.exitCode = 1; });
    server.listen(port, host, () => console.log(`youjian-cloud listening on http://${host}:${port}`));
  } catch (err) { console.error('云服务启动失败：' + err.message); process.exitCode = 1; }
}
