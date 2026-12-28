/* 本地状态、照片凭证与云备份数据模型。地点和定位统一存储为 WGS-84。 */
(function (global) {
  const KEY = 'tudaka_state_v1';
  const MEDIA_DB = 'youjian_media_v1', MEDIA_STORE = 'files';
  // icon 存 PixelIcons 的 key（js/pixel-icons.js 统一映射到像素 PNG），不存 emoji 字符。
  const CAT = {
    '景点': { icon: 'category-scenic', color: '#2fa58a' }, '美食': { icon: 'category-food', color: '#d98a3f' },
    '运动': { icon: 'category-sport', color: '#3f9fb5' }, '学习': { icon: 'category-study', color: '#7f8ad9' },
    '购物': { icon: 'category-shopping', color: '#c9779f' }, '咖啡': { icon: 'category-coffee', color: '#a88662' },
    '文化': { icon: 'category-culture', color: '#9a82d6' }, '娱乐': { icon: 'category-fun', color: '#d98570' },
    '交通': { icon: 'category-transit', color: '#4f9bb0' }, '自然': { icon: 'category-nature', color: '#79b565' },
    '打卡': { icon: 'pin', color: '#8a97a8' }
  };
  const MIN_RADIUS = 25, MAX_RADIUS = 300, MIN_REWARD = 5, MAX_REWARD = 60;
  const MAX_MEDIA = 2000, MAX_DATA_URL = 700000;
  const uid = () => 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  const clone = value => JSON.parse(JSON.stringify(value));
  const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj || {}, key);
  // 属性与商店类别是状态 schema 的一部分：storage 归一化与 rewards 派生共用这一份列表。
  const ATTRIBUTE_KEYS = ['atk', 'def', 'luck'];
  const SHOP_KINDS = ['title', 'frame'];
  const zeroAttributes = () => Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, 0]));
  const emptyShopEquipped = () => Object.fromEntries(SHOP_KINDS.map(kind => [kind, '']));

  function defaultAchievement() {
    return { visited: {}, total: 0, points: 0, usedPhotos: {}, streak: { count: 0, last: 0 } };
  }
  function defaultState() {
    return {
      version: 7, createdAt: Date.now(), points: 0, experience: 0,
      attributes: zeroAttributes(), pointsDB: [], seeded: false,
      checkins: [], visited: {}, badges: [], souvenirs: {}, codexClaimed: {}, expeditionClaimed: {}, daily: { date: '', awarded: {} },
      shopOwned: {}, shopEquipped: emptyShopEquipped(),
      streak: { count: 0, last: 0 },
      totalCheckins: 0, nearbyCenter: null, catalogInitialized: false,
      arrivals: [], discovery: { auto: true, center: null, lastSuccessAt: 0 },
      profile: { name: '探索者', avatar: '', bio: '正在探索城市的每一个角落' },
      media: [],
      cloud: { enabled: false, baseUrl: '', token: '', space: 'user-default', autoSync: true,
        lastSyncAt: 0, lastSyncStatus: '' },
      social: { posts: [], likes: {}, following: [] },
      // V1.3.0 异世界地图 / NPC 讨伐：战斗进行中、BOSS 次数与冷却 / 首杀、讨伐记录、故事任务、好友与同行、奖励属性点。
      battle: null, bossAttempts: {}, bossClaimed: {}, bossCooldown: {}, huntLog: [],
      storyTasks: {}, friends: {}, companion: '', attributeBonus: 0, npcTalks: {},
      luckEventAt: 0, luckEventLog: [],
      achievement: defaultAchievement(), legacyBadges: [], legacySouvenirs: {}
    };
  }

  function normalizePoint(p) {
    if (!p) return null;
    const lat = Number(p.lat), lng = Number(p.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    const cat = CAT[p.cat] ? p.cat : '打卡';
    const clamp = (v, lo, hi, dft) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dft;
    };
    return {
      id: String(p.id || uid()).slice(0, 120),
      name: String(p.name || '未命名地点').slice(0, 40), cat,
      desc: String(p.desc || '').slice(0, p.custom ? 280 : 80), lat, lng,
      radius: clamp(p.radius, MIN_RADIUS, MAX_RADIUS, 70),
      reward: clamp(p.reward, MIN_REWARD, MAX_REWARD, 14),
      address: String(p.address || '').slice(0, 160), real: !!p.real, demo: !!p.custom && p.demo === true,
      ...(p.custom ? { coverId: String(p.coverId || '').slice(0, 120) } : {}),
      custom: !!p.custom, source: String(p.source || '自定义').slice(0, 40),
      sourceUrl: String(p.sourceUrl || '').slice(0, 300), coordinateSystem: 'WGS84',
      generated: p.generated === true, generationVersion: String(p.generationVersion || '').slice(0, 40),
      coordinateKind: p.coordinateKind === 'area-center' ? 'area-center' : 'node',
      entranceVerified: p.entranceVerified === true, accessVerified: p.accessVerified === true,
      verification: String(p.verification || '').slice(0, 160), locationHint: String(p.locationHint || '').slice(0, 160),
      world: p.world === 'otherworld' ? 'otherworld' : 'reality',
      ...(Number(p.rating) > 0 ? { rating: Number(p.rating) } : {}),
      ...(p.openHours ? { openHours: String(p.openHours).slice(0, 80) } : {}),
      ...(p.area ? { area: String(p.area).slice(0, 80) } : {}),
      ...(p.adcode ? { adcode: String(p.adcode).slice(0, 12) } : {})
    };
  }

  function normalizeDiscovery(value) {
    const d = value && typeof value === 'object' ? value : {};
    const c = d.center;
    return { auto: d.auto !== false, center: c && typeof c.lat === 'number' && typeof c.lng === 'number' &&
      Number.isFinite(c.lat) && Number.isFinite(c.lng) && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180 ? { lat: c.lat, lng: c.lng } : null,
      lastSuccessAt: Number.isFinite(d.lastSuccessAt) ? Math.max(0, d.lastSuccessAt) : 0 };
  }
  function normalizeArrival(value) {
    if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id || value.id.length > 160 ||
        typeof value.pointId !== 'string' || !value.pointId || value.pointId.length > 120 ||
        typeof value.name !== 'string' || !value.name.trim() || value.source !== 'android-background' ||
        typeof value.lat !== 'number' || typeof value.lng !== 'number' || !Number.isFinite(value.lat) || !Number.isFinite(value.lng) ||
        Math.abs(value.lat) > 90 || Math.abs(value.lng) > 180 || !Number.isFinite(value.ts) || value.ts <= 0 ||
        value.ts > Date.now() + 60000 || !Number.isFinite(value.accuracy) || value.accuracy < 0 || value.accuracy > 100 ||
        !Number.isFinite(value.dwellMs) || value.dwellMs < 20000) return null;
    return { id: value.id, pointId: value.pointId, name: value.name.slice(0, 40), lat: value.lat, lng: value.lng,
      accuracy: value.accuracy, ts: value.ts, dwellMs: value.dwellMs, source: 'android-background' };
  }

  function normalizeMedia(m) {
    if (!m || !m.id) return null;
    const kind = ['avatar', 'cover'].includes(m.kind) ? m.kind : 'photo';
    const id = String(m.id).slice(0, 120);
    const mime = String(m.mime || 'image/jpeg').slice(0, 80);
    const dataUrl = typeof m.dataUrl === 'string' ? m.dataUrl : '';
    if (dataUrl && dataUrl.length > MAX_DATA_URL) return null;
    return { id, kind, mime, createdAt: Number(m.createdAt) || Date.now(),
      pointId: m.pointId ? String(m.pointId).slice(0, 120) : '',
      caption: String(m.caption || '').slice(0, 280) };
  }
  // 系统预设头像已下线；历史遗留 emoji 头像在 normalizeProfile 中统一清空，只认上传照片。
  function normalizeProfile(profile) {
    const p = profile && typeof profile === 'object' ? profile : {};
    const raw = typeof p.avatar === 'string' ? p.avatar.trim() : '';
    const avatar = raw.startsWith('media:') ? raw.slice(0, 160) : '';
    return { name: String(p.name || '探索者').trim().slice(0, 24) || '探索者',
      avatar, bio: String(p.bio || '').trim().slice(0, 120) };
  }
  function normalizeCloud(cloud) {
    const c = cloud && typeof cloud === 'object' ? cloud : {};
    let baseUrl = String(c.baseUrl || '').trim().replace(/\/+$/, '');
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) baseUrl = '';
    const space = String(c.space || 'user-default').trim().replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 64) || 'user-default';
    return { enabled: !!c.enabled && !!baseUrl, baseUrl: baseUrl.slice(0, 300),
      token: String(c.token || '').slice(0, 500), space, autoSync: c.autoSync !== false, useProxy: c.useProxy !== false,
      lastSyncAt: Number(c.lastSyncAt) || 0, lastSyncStatus: String(c.lastSyncStatus || '').slice(0, 80) };
  }
  function normalizeAttributes(value) {
    const src = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const num = v => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0; };
    return Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, num(src[key])]));
  }
  // 异世界商店：已购外观（id -> 购买时间戳）与已装备外观（称号 / 头像框各至多 1 件，且必须已购）。
  const RESERVED_KEYS = ['__proto__', 'constructor', 'prototype'];
  function normalizeShopOwned(value) {
    const src = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const out = {};
    Object.keys(src).forEach(key => {
      if (!key || key.length > 120 || RESERVED_KEYS.includes(key)) return;
      const at = src[key];
      if (typeof at === 'number' && Number.isFinite(at) && at >= 0) out[key] = at;
    });
    return out;
  }
  function normalizeShopEquipped(value, owned) {
    const src = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const out = {};
    SHOP_KINDS.forEach(kind => {
      const id = typeof src[kind] === 'string' ? src[kind].trim().slice(0, 120) : '';
      out[kind] = id && id.startsWith(kind + ':') && Object.prototype.hasOwnProperty.call(owned, id) ? id : '';
    });
    return out;
  }
  function normalizeAchievement(a) {
    const src = a && typeof a === 'object' ? a : {};
    const visited = src.visited && typeof src.visited === 'object' ? src.visited : {};
    const usedPhotos = src.usedPhotos && typeof src.usedPhotos === 'object' ? src.usedPhotos : {};
    return { visited, usedPhotos, total: Math.max(0, Number(src.total) || 0), points: Math.max(0, Number(src.points) || 0),
      streak: { count: Math.max(0, Number(src.streak && src.streak.count) || 0), last: Number(src.streak && src.streak.last) || 0 } };
  }

  // 异世界地图 / NPC 讨伐的 state 字段归一化：缺字段补默认值（state 仍 version 7）。
  function safeMap(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }
  function normalizeCountMap(value, integer) {
    const src = safeMap(value), out = {};
    Object.keys(src).forEach(key => {
      if (!key || key.length > 160 || RESERVED_KEYS.includes(key)) return;
      const n = Number(src[key]);
      if (!Number.isFinite(n) || n < 0) return;
      out[key] = integer ? Math.floor(n) : n;
    });
    return out;
  }
  function normalizeBattle(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
    const bossId = text(value.bossId, 160), pointId = text(value.pointId, 160);
    const nums = ['startedAt', 'endsAt', 'stayMs', 'coefficient', 'effectiveStrength', 'baseStrength', 'cooldownMs'];
    if (!bossId || !pointId || nums.some(k => !Number.isFinite(Number(value[k])) || Number(value[k]) < 0)) return null;
    return { bossId, pointId, startedAt: Number(value.startedAt), endsAt: Number(value.endsAt),
      stayMs: Number(value.stayMs), coefficient: Number(value.coefficient), effectiveStrength: Number(value.effectiveStrength),
      baseStrength: Number(value.baseStrength), cooldownMs: Number(value.cooldownMs) };
  }
  function normalizeHuntLog(value) {
    if (!Array.isArray(value)) return [];
    const out = [];
    value.slice(0, 100).forEach((row, i) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return;
      const bossId = typeof row.bossId === 'string' ? row.bossId.slice(0, 160) : '';
      if (!bossId || !Number.isFinite(Number(row.ts))) return;
      out.push({ id: typeof row.id === 'string' && row.id ? row.id.slice(0, 160) : 'hunt-restored-' + i,
        bossId, bossName: typeof row.bossName === 'string' ? row.bossName.slice(0, 80) : '',
        pointId: typeof row.pointId === 'string' ? row.pointId.slice(0, 160) : '',
        pointName: typeof row.pointName === 'string' ? row.pointName.slice(0, 80) : '',
        kind: row.kind === 'big' ? 'big' : 'small', win: row.win === true, ts: Number(row.ts),
        coinsLost: Math.max(0, Math.floor(Number(row.coinsLost) || 0)), firstKill: row.firstKill === true,
        rewardCoins: Math.max(0, Math.floor(Number(row.rewardCoins) || 0)),
        rewardExp: Math.max(0, Math.floor(Number(row.rewardExp) || 0)),
        rewardAttrPoints: Math.max(0, Math.floor(Number(row.rewardAttrPoints) || 0)) });
    });
    return out;
  }
  function normalizeStoryTasks(value) {
    const src = safeMap(value), out = {};
    Object.keys(src).forEach(key => {
      if (!key || key.length > 160 || RESERVED_KEYS.includes(key)) return;
      const row = src[key];
      if (!row || typeof row !== 'object' || Array.isArray(row)) return;
      const npcId = typeof row.npcId === 'string' && row.npcId ? row.npcId.slice(0, 160) : key;
      const targetPointId = typeof row.targetPointId === 'string' ? row.targetPointId.slice(0, 160) : '';
      if (!targetPointId) return;
      out[npcId] = { npcId, npcPointId: typeof row.npcPointId === 'string' ? row.npcPointId.slice(0, 160) : '',
        npcName: typeof row.npcName === 'string' ? row.npcName.slice(0, 80) : '',
        targetPointId, state: row.state === 'done' ? 'done' : 'active',
        givenAt: Number.isFinite(Number(row.givenAt)) ? Math.max(0, Number(row.givenAt)) : 0,
        doneAt: Number.isFinite(Number(row.doneAt)) && Number(row.doneAt) > 0 ? Number(row.doneAt) : 0 };
    });
    return out;
  }
  function normalizeFriends(value) {
    const src = safeMap(value), out = {};
    Object.keys(src).forEach(key => {
      if (!key || key.length > 160 || RESERVED_KEYS.includes(key)) return;
      const row = src[key];
      if (!row || typeof row !== 'object' || Array.isArray(row)) return;
      const id = typeof row.id === 'string' && row.id ? row.id.slice(0, 160) : key;
      const strength = Number(row.strength);
      out[id] = { id, name: typeof row.name === 'string' ? row.name.slice(0, 80) : '',
        pointId: typeof row.pointId === 'string' ? row.pointId.slice(0, 160) : '',
        becameAt: Number.isFinite(Number(row.becameAt)) ? Math.max(0, Number(row.becameAt)) : 0,
        strength: Number.isFinite(strength) && strength >= 0 ? strength : 10 };
    });
    return out;
  }

  function rebuildAchievement(raw) {
    const a = defaultAchievement();
    const rows = Array.isArray(raw.checkins) ? raw.checkins.filter(c => c && c.photoId && c.photoVerified !== false) : [];
    rows.sort((x, y) => (Number(x.ts) || 0) - (Number(y.ts) || 0)).forEach(c => {
      const photoId = String(c.photoId);
      if (hasOwn(a.usedPhotos, photoId)) return;
      a.usedPhotos[photoId] = true; a.total += 1; a.points += Math.max(0, Number(c.reward) || 0);
      const cur = a.visited[c.pointId] || { count: 0, firstTs: Number(c.ts) || Date.now(), lastTs: 0, photoId: '' };
      cur.count += 1; cur.lastTs = Number(c.ts) || Date.now(); if (!cur.photoId) cur.photoId = photoId;
      a.visited[c.pointId] = cur;
    });
    let previousDay = 0, streak = 0;
    rows.forEach(c => {
      const d = new Date(Number(c.ts) || 0); if (!Number.isFinite(d.getTime())) return;
      const day = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
      if (day === previousDay) return;
      streak = previousDay && day - previousDay === 86400000 ? streak + 1 : 1; previousDay = day;
    });
    a.streak = { count: streak, last: previousDay }; return a;
  }

  function migrate(raw) {
    const base = defaultState(), src = raw && typeof raw === 'object' ? raw : {};
    const s = Object.assign(base, src);
    s.pointsDB = (Array.isArray(s.pointsDB) ? s.pointsDB : []).filter(p => p && (!p.coordinateSystem || /^(WGS84|WGS-84)$/i.test(p.coordinateSystem))).map(normalizePoint).filter(Boolean);
    s.checkins = Array.isArray(s.checkins) ? s.checkins : [];
    s.discovery = normalizeDiscovery(s.discovery);
    const arrivalIds = new Set();
    s.arrivals = (Array.isArray(s.arrivals) ? s.arrivals : []).map(normalizeArrival).filter(row => {
      if (!row || arrivalIds.has(row.id)) return false;
      arrivalIds.add(row.id); return true;
    }).sort((a, b) => b.ts - a.ts).slice(0, 500);
    s.visited = s.visited && typeof s.visited === 'object' ? s.visited : {};
    s.souvenirs = s.souvenirs && typeof s.souvenirs === 'object' ? s.souvenirs : {};
    s.codexClaimed = s.codexClaimed && typeof s.codexClaimed === 'object' && !Array.isArray(s.codexClaimed) ? s.codexClaimed : {};
    s.expeditionClaimed = s.expeditionClaimed && typeof s.expeditionClaimed === 'object' && !Array.isArray(s.expeditionClaimed) ? s.expeditionClaimed : {};
    s.daily = s.daily && typeof s.daily === 'object' && !Array.isArray(s.daily) ? s.daily : { date: '', awarded: {} };
    if (!s.daily.awarded || typeof s.daily.awarded !== 'object' || Array.isArray(s.daily.awarded)) s.daily.awarded = {};
    s.badges = Array.isArray(s.badges) ? s.badges : [];
    s.totalCheckins = Math.max(Number(s.totalCheckins) || 0, s.checkins.length);
    s.points = Math.max(0, Number(s.points) || 0);
    s.experience = Number.isFinite(Number(s.experience)) ? Math.max(0, Number(s.experience)) : 0;
    s.attributes = normalizeAttributes(s.attributes);
    s.shopOwned = normalizeShopOwned(s.shopOwned);
    s.shopEquipped = normalizeShopEquipped(s.shopEquipped, s.shopOwned);
    s.battle = normalizeBattle(s.battle);
    s.bossAttempts = normalizeCountMap(s.bossAttempts, true);
    s.bossClaimed = normalizeCountMap(s.bossClaimed, false);
    s.bossCooldown = normalizeCountMap(s.bossCooldown, false);
    s.huntLog = normalizeHuntLog(s.huntLog);
    s.storyTasks = normalizeStoryTasks(s.storyTasks);
    s.friends = normalizeFriends(s.friends);
    s.npcTalks = normalizeCountMap(s.npcTalks, true);
    s.companion = typeof s.companion === 'string' && hasOwn(s.friends, s.companion) ? s.companion : '';
    s.attributeBonus = Math.max(0, Math.floor(Number(s.attributeBonus) || 0));
    s.luckEventAt = Math.max(0, Number(s.luckEventAt) || 0);
    s.luckEventLog = (Array.isArray(s.luckEventLog) ? s.luckEventLog : []).filter(row => row && typeof row === 'object' && !Array.isArray(row) && typeof row.name === 'string').slice(0, 50);
    s.profile = normalizeProfile(s.profile); s.cloud = normalizeCloud(s.cloud);
    s.media = (Array.isArray(s.media) ? s.media : []).map(normalizeMedia).filter(Boolean);
    s.social = s.social && typeof s.social === 'object' ? s.social : base.social;
    s.social.posts = (Array.isArray(s.social.posts) ? s.social.posts : []).filter(p => p && typeof p.id === 'string').slice(0, 250).map(p => ({ id: p.id.slice(0, 120), comments: (Array.isArray(p.comments) ? p.comments : []).filter(c => c && typeof c.text === 'string').slice(-50).map(c => ({ id: String(c.id || uid()), name: String(c.name || '探索者').slice(0, 24), text: c.text.slice(0, 160), ts: Number(c.ts) || 0 })) }));
    s.social.likes = s.social.likes && typeof s.social.likes === 'object' && !Array.isArray(s.social.likes) ? s.social.likes : {};
    s.social.following = (Array.isArray(s.social.following) ? s.social.following : []).filter(id => typeof id === 'string').slice(0, 200);
    s.social.savedPosts = (Array.isArray(s.social.savedPosts) ? s.social.savedPosts : []).filter(id => typeof id === 'string').slice(0, 300);
    const saved = s.social.savedPoints && typeof s.social.savedPoints === 'object' && !Array.isArray(s.social.savedPoints) ? Object.values(s.social.savedPoints) : [];
    s.social.savedPoints = Object.fromEntries(saved.slice(0, 1000).map(normalizePoint).filter(Boolean).map(p => [p.id, p]));
    s.revision = Math.max(0, Number(s.revision) || 0);
    if (Number(src.version) < 5) {
      s.legacyBadges = Array.isArray(src.badges) ? src.badges.slice() : [];
      s.legacySouvenirs = src.souvenirs && typeof src.souvenirs === 'object' ? clone(src.souvenirs) : {};
      s.badges = []; s.souvenirs = {}; s.achievement = rebuildAchievement(s); s.version = 5;
    } else {
      s.legacyBadges = Array.isArray(s.legacyBadges) ? s.legacyBadges : [];
      s.legacySouvenirs = s.legacySouvenirs && typeof s.legacySouvenirs === 'object' ? s.legacySouvenirs : {};
      s.achievement = normalizeAchievement(s.achievement);
    }
    if (Number(src.version) < 6) {
      // v6：内置上海地标目录已删除；清掉旧的本地地标/附近缓存地点（用户自建点保留），并让自动联网重新拉取。
      s.pointsDB = s.pointsDB.filter(p => p.custom);
      s.nearbyCenter = null;
      s.discovery = normalizeDiscovery({ ...s.discovery, center: null, lastSuccessAt: 0 });
      s.seeded = false; s.catalogInitialized = false; s.version = 6;
    }
    if (Number(src.version) < 7) { s.version = 7; }
    s.streak = s.streak && typeof s.streak === 'object' ? s.streak : { count: 0, last: 0 };
    return s;
  }

  function load() {
    try { return migrate(JSON.parse((global.localStorage && global.localStorage.getItem(KEY)) || '{}')); }
    catch (_) { return defaultState(); }
  }
  let state = load();
  const photoReady = new Set();
  const canUseIDB = () => !!(global.indexedDB && typeof global.indexedDB.open === 'function');
  function openMediaDB() {
    if (!canUseIDB()) return Promise.reject(new Error('当前浏览器不支持照片本地存储'));
    return new Promise((resolve, reject) => {
      const req = global.indexedDB.open(MEDIA_DB, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(MEDIA_STORE)) req.result.createObjectStore(MEDIA_STORE, { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error || new Error('照片数据库打开失败'));
    });
  }
  function idbPut(record) {
    return openMediaDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite'); tx.objectStore(MEDIA_STORE).put(record);
      tx.oncomplete = () => { db.close(); resolve(true); }; tx.onabort = tx.onerror = () => { db.close(); reject(new Error('照片保存失败，请检查浏览器可用空间后重试')); };
    }));
  }
  function idbGet(id) {
    return openMediaDB().then(db => new Promise((resolve, reject) => {
      const req = db.transaction(MEDIA_STORE, 'readonly').objectStore(MEDIA_STORE).get(id);
      req.onsuccess = () => { db.close(); resolve(req.result || null); }; req.onerror = () => { db.close(); reject(req.error); };
    }));
  }
  function idbDelete(id) {
    if (!canUseIDB()) return Promise.resolve(true);
    return openMediaDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite'); tx.objectStore(MEDIA_STORE).delete(id);
      tx.oncomplete = () => { db.close(); resolve(true); }; tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
    }));
  }
  function idbClear() {
    if (!canUseIDB()) return Promise.resolve(true);
    return openMediaDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite'); tx.objectStore(MEDIA_STORE).clear();
      tx.oncomplete = () => { db.close(); resolve(true); }; tx.onerror = () => { db.close(); reject(tx.error); };
    }));
  }

  function save(next) {
    const target = next || state;
    try { global.localStorage.setItem(KEY, JSON.stringify(target)); return true; } catch (_) { return false; }
  }
  function transaction(fn) {
    const before = state;
    let stored;
    try { stored = JSON.parse(global.localStorage.getItem(KEY) || 'null'); } catch (_) { stored = null; }
    if (stored && Number(stored.revision) > (Number(state.revision) || 0)) state = migrate(stored);
    const baseRevision = Number(state.revision) || 0, draft = clone(state);
    try {
      const result = fn(draft), normalized = migrate(draft);
      let currentRevision = 0;
      try { currentRevision = Number(JSON.parse(global.localStorage.getItem(KEY) || '{}').revision) || 0; } catch (_) {}
      if (currentRevision > baseRevision) throw new Error('数据已在其他页面更新，请重试');
      normalized.revision = baseRevision + 1;
      if (!save(normalized)) throw new Error('本地存储空间不足，请先导出备份后清理浏览器空间');
      state = normalized; return result;
    } catch (err) { state = stored && Number(stored.revision) > (Number(before.revision) || 0) ? migrate(stored) : before; throw err; }
  }
  function runExclusive(fn) {
    return global.navigator && global.navigator.locks ? global.navigator.locks.request('youjian-state-write', fn) : Promise.resolve().then(fn);
  }
  if (global.addEventListener) global.addEventListener('storage', event => {
    if (event.key !== KEY || !event.newValue) return;
    try { const next = migrate(JSON.parse(event.newValue)); if (Number(next.revision) < Number(state.revision)) return; state = next; global.dispatchEvent(new CustomEvent('storechange')); } catch (_) {}
  });
  function reset() { state = defaultState(); photoReady.clear(); save(); idbClear().catch(() => {}); }

  // 以下三个接口仅在测试夹具提供 PlaceCatalog 时才有意义；应用运行时不加载任何内置地点目录。
  function catalogPoints() {
    const catalog = global.PlaceCatalog; if (!catalog || !Array.isArray(catalog.points)) return [];
    return catalog.points.map(p => normalizePoint({ ...p, source: p.source || '地标目录' })).filter(Boolean);
  }
  function initializeCatalog() {
    if (state.catalogInitialized) return state.pointsDB;
    transaction(draft => {
      if (!draft.pointsDB.length) { const pts = catalogPoints(); if (pts.length) { draft.pointsDB = pts; const c = global.PlaceCatalog; draft.nearbyCenter = c && c.center ? { lat: c.center.lat, lng: c.center.lng } : null; } }
      draft.catalogInitialized = true;
    }); return state.pointsDB;
  }
  function reseedFromCatalog() {
    transaction(draft => {
      const custom = draft.pointsDB.filter(p => p.custom || p.world === 'otherworld').map(normalizePoint).filter(Boolean), ids = new Set(custom.map(p => p.id));
      draft.pointsDB = catalogPoints().filter(p => !ids.has(p.id)).concat(custom); draft.seeded = true;
      const c = global.PlaceCatalog && global.PlaceCatalog.center; if (c) draft.nearbyCenter = { lat: c.lat, lng: c.lng };
    }); return state.pointsDB;
  }
  function replaceNearbyPoints(points, center) {
    transaction(draft => {
      const keep = draft.pointsDB.filter(p => p.custom || p.world === 'otherworld').map(normalizePoint).filter(Boolean), merged = new Map(keep.map(p => [p.id, p]));
      (Array.isArray(points) ? points : []).forEach(p => { const n = normalizePoint({ ...p, real: true, source: p.source || 'OpenStreetMap', world: 'reality' }); if (n) merged.set(n.id, n); });
      draft.pointsDB = [...merged.values()]; if (center) draft.nearbyCenter = { lat: Number(center.lat), lng: Number(center.lng) }; draft.seeded = true;
    }); return state.pointsDB;
  }
  // 打卡留档：把内存里（POI.nearby）的高德点（含详情字段）复制进 pointsDB，永久保留历史。
  function archivePoint(p) {
    const n = normalizePoint({ ...p, real: true, world: 'reality' });
    if (!n) return null;
    transaction(draft => { if (!draft.pointsDB.some(x => x.id === n.id)) draft.pointsDB.push(n); });
    return n;
  }
  function customPoint(p) {
    if (!global.Geo.isValidCoordinate(p)) throw new Error('请先获取有效定位');
    return normalizePoint({ id: uid(), radius: 150, reward: 12, custom: true, real: false, source: '自定义', ...p });
  }
  function addPoint(p) {
    const item = customPoint(p);
    transaction(draft => { if (!draft.pointsDB.some(p => p.id === item.id)) draft.pointsDB.push(item); }); return item;
  }

  // cover 未传时保留原图，null 表示明确移除。先暂存新图片，再一次提交地点和媒体索引。
  async function saveCustomPoint({ original, location, name, desc, cover }) {
    name = String(name || '').trim();
    if (!name) throw new Error('请填写打卡点名称');
    if (original && !original.custom) throw new Error('只能编辑自己创建的打卡点');
    const base = original || customPoint({ lat: location?.lat, lng: location?.lng, demo: location?.simulating });
    const item = normalizePoint({ ...base, name, desc: String(desc || '').trim() });
    if (!item) throw new Error('打卡点坐标无效');
    if (cover !== undefined) item.coverId = cover ? cover.id : '';
    const meta = cover && normalizeMedia({ ...cover, kind: 'cover', pointId: item.id });
    if (cover && (!meta || meta.id !== cover.id || !/^data:image\/jpeg;base64,.+/.test(cover.dataUrl) || cover.mime !== 'image/jpeg')) {
      throw new Error('地点照片无效，请重新选择');
    }
    return runExclusive(async () => {
      if (meta) {
        if (getMedia(meta.id)) throw new Error('请重新选择一张照片');
        await idbPut({ id: meta.id, kind: meta.kind, mime: meta.mime, dataUrl: cover.dataUrl, createdAt: meta.createdAt });
      }
      let obsolete;
      try {
        transaction(draft => {
          const index = draft.pointsDB.findIndex(p => p.id === item.id);
          const current = draft.pointsDB[index];
          if (original) {
            if (!current?.custom || ['lat', 'lng', 'name', 'desc', 'coverId'].some(key => current[key] !== original[key])) {
              throw new Error('地点已在其他页面更新，请关闭后重新编辑');
            }
            const updated = { ...current, name: item.name, desc: item.desc, coverId: item.coverId };
            draft.pointsDB[index] = updated;
            if (hasOwn(draft.social.savedPoints, item.id)) draft.social.savedPoints[item.id] = updated;
          } else {
            if (current) throw new Error('地点已存在，请重试');
            draft.pointsDB.push(item);
          }
          if (current?.coverId && current.coverId !== item.coverId) {
            obsolete = draft.media.find(m => m.id === current.coverId && m.kind === 'cover');
            if (obsolete) draft.media = draft.media.filter(m => m.id !== obsolete.id);
          }
          if (meta) {
            if (draft.media.length >= MAX_MEDIA) throw new Error('本机图片已达上限，请先备份并清理');
            draft.media.push(meta);
          }
        });
      } catch (error) {
        if (meta) await idbDelete(meta.id).catch(() => {});
        throw error;
      }
      if (obsolete) await idbDelete(obsolete.id).catch(() => {});
      return state.pointsDB.find(p => p.id === item.id);
    });
  }

  function setDiscovery(value) {
    return transaction(d => { d.discovery = normalizeDiscovery({ ...d.discovery, ...value }); return d.discovery; });
  }
  function mergeArrivalVisits(visits) {
    if (!Array.isArray(visits) || visits.length > 500) throw new Error('后台到访记录格式或数量无效');
    const normalized = visits.map(normalizeArrival);
    if (normalized.some(row => !row)) throw new Error('后台到访记录含无效定位，未确认原生队列');
    return transaction(d => {
      const ids = new Set(d.arrivals.map(row => row.id)); let added = 0;
      for (const row of normalized) {
        if (ids.has(row.id)) continue;
        ids.add(row.id); d.arrivals.push(row); added++;
      }
      d.arrivals = d.arrivals.sort((a, b) => b.ts - a.ts).slice(0, 500);
      return { added, ids: normalized.map(row => row.id) };
    });
  }

  function authorizePhoto(id) {
    const key = String(id || ''); if (!key || hasOwn(state.achievement && state.achievement.usedPhotos, key) || !state.media.some(m => m.id === key && m.kind === 'photo')) return false;
    photoReady.add(key); return true;
  }
  function isPhotoReady(id) { const key = String(id || ''); return !!key && photoReady.has(key) && !hasOwn(state.achievement && state.achievement.usedPhotos, key) && !!state.media.find(m => m.id === key && m.kind === 'photo'); }
  function consumePhoto(id) { const key = String(id || ''); if (!photoReady.has(key)) return false; photoReady.delete(key); return true; }
  function saveMedia(media) {
    const item = normalizeMedia(media); if (!item) throw new Error('照片格式无效或过大');
    const dataUrl = typeof media.dataUrl === 'string' ? media.dataUrl : '';
    if (dataUrl && !canUseIDB()) throw new Error('当前浏览器不支持照片本地存储');
    const commit = () => {
      transaction(draft => {
        if (!draft.media.some(m => m.id === item.id) && draft.media.length >= MAX_MEDIA) throw new Error('本机已保存 2000 张图片，请先完整备份并清理后再上传');
        draft.media = draft.media.filter(m => m.id !== item.id); draft.media.push(item);
      });
      if (item.kind === 'photo') authorizePhoto(item.id); return item;
    };
    if (!dataUrl) return commit();
    return idbPut({ id: item.id, kind: item.kind, mime: item.mime, dataUrl, createdAt: item.createdAt }).then(commit).catch(async err => { await idbDelete(item.id).catch(() => {}); throw err; });
  }
  function getMedia(id) { return state.media.find(m => m.id === String(id || '')) || null; }
  function getMediaData(id) { return idbGet(String(id || '')).then(row => row && row.dataUrl ? row : null); }
  function removeMedia(id) { const key = String(id || ''); photoReady.delete(key); const result = transaction(d => { d.media = d.media.filter(m => m.id !== key); return true; }); idbDelete(key).catch(() => {}); return result; }

  function setProfile(profile) { return transaction(d => { d.profile = normalizeProfile({ ...d.profile, ...profile }); return d.profile; }); }
  function setCloud(cloud) { return transaction(d => { d.cloud = normalizeCloud({ ...d.cloud, ...cloud }); return d.cloud; }); }
  function updateCloudStatus(status, at) { return transaction(d => { d.cloud.lastSyncStatus = String(status || '').slice(0, 80); d.cloud.lastSyncAt = Number(at) || Date.now(); return d.cloud; }); }

  function exportBackup() { const copy = clone(state); if (copy.cloud) copy.cloud.token = ''; return { format: 'youjian-backup', version: 1, createdAt: new Date().toISOString(), state: copy, media: (state.media || []).map(clone) }; }
  async function exportBackupAsync() {
    const envelope = exportBackup();
    envelope.media = [];
    for (const meta of envelope.state.media || []) {
      const row = await getMediaData(meta.id).catch(() => null);
      if (!row || !row.dataUrl) throw new Error('有照片未在本机保存，无法生成完整备份；请先恢复原始照片');
      envelope.media.push({ id: meta.id, kind: meta.kind, mime: meta.mime, dataUrl: row.dataUrl, createdAt: meta.createdAt });
    }
    return envelope;
  }
  function validateEnvelope(envelope) {
    const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
    if (!object(envelope) || envelope.format !== 'youjian-backup' || envelope.version !== 1 || !object(envelope.state) || !Array.isArray(envelope.media)) throw new Error('备份格式不受支持');
    const s = envelope.state;
    const checkKeys = value => { if (!value || typeof value !== 'object') return; for (const key of Object.keys(value)) { if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('备份含不受支持的对象字段'); checkKeys(value[key]); } };
    checkKeys(s);
    if (s.social != null) {
      const social = s.social;
      if (!object(social) || (social.posts != null && (!Array.isArray(social.posts) || social.posts.some(p => !object(p) || typeof p.id !== 'string' || (p.comments != null && !Array.isArray(p.comments))))) || (social.savedPosts != null && !Array.isArray(social.savedPosts)) || (social.following != null && !Array.isArray(social.following)) || (social.likes != null && !object(social.likes)) || (social.savedPoints != null && !object(social.savedPoints))) throw new Error('备份的旅迹互动数据结构无效');
    }
    if (!Number.isInteger(s.version) || s.version < 1 || s.version > 7) throw new Error('备份数据版本不受支持');
    if (!Array.isArray(s.pointsDB) || s.pointsDB.length > 5000 || !Array.isArray(s.checkins) || s.checkins.length > 200 || !object(s.visited) || !object(s.souvenirs)) throw new Error('备份地点或记录结构无效');
    if (typeof s.points !== 'number' || !Number.isFinite(s.points) || s.points < 0) throw new Error('备份金币格式无效');
    if (s.experience != null && (typeof s.experience !== 'number' || !Number.isFinite(s.experience) || s.experience < 0)) throw new Error('备份经验格式无效');
    if (s.expeditionClaimed != null && !object(s.expeditionClaimed)) throw new Error('备份章节通关记录格式无效');
    if (s.attributes != null && (!object(s.attributes) || ['atk', 'def', 'luck'].some(k => s.attributes[k] != null &&
        (typeof s.attributes[k] !== 'number' || !Number.isFinite(s.attributes[k]) || s.attributes[k] < 0)))) throw new Error('备份属性点格式无效');
    if (s.shopOwned != null && (!object(s.shopOwned) || Object.keys(s.shopOwned).some(k => !k || k.length > 120 ||
        typeof s.shopOwned[k] !== 'number' || !Number.isFinite(s.shopOwned[k]) || s.shopOwned[k] < 0))) throw new Error('备份商店已购外观格式无效');
    if (s.shopEquipped != null && (!object(s.shopEquipped) || ['title', 'frame'].some(k => s.shopEquipped[k] != null &&
        (typeof s.shopEquipped[k] !== 'string' || s.shopEquipped[k].length > 120)))) throw new Error('备份外观装备格式无效');
    if (s.battle != null && s.battle !== null && (!object(s.battle) || typeof s.battle.bossId !== 'string' || typeof s.battle.pointId !== 'string' ||
        ['startedAt', 'endsAt', 'stayMs', 'coefficient', 'effectiveStrength', 'baseStrength', 'cooldownMs'].some(k =>
          typeof s.battle[k] !== 'number' || !Number.isFinite(s.battle[k]) || s.battle[k] < 0))) throw new Error('备份挑战状态格式无效');
    for (const key of ['bossAttempts', 'bossClaimed', 'bossCooldown']) {
      if (s[key] != null && (!object(s[key]) || Object.keys(s[key]).some(k => !k || k.length > 160 ||
          typeof s[key][k] !== 'number' || !Number.isFinite(s[key][k]) || s[key][k] < 0))) throw new Error('备份 BOSS 记录格式无效');
    }
    if (s.npcTalks != null && (!object(s.npcTalks) || Object.keys(s.npcTalks).some(k => !k || k.length > 160 ||
        typeof s.npcTalks[k] !== 'number' || !Number.isFinite(s.npcTalks[k]) || s.npcTalks[k] < 0))) throw new Error('备份 NPC 对话记录格式无效');
    if (s.huntLog != null && (!Array.isArray(s.huntLog) || s.huntLog.length > 100 || s.huntLog.some(row => !object(row) ||
        typeof row.bossId !== 'string' || typeof row.win !== 'boolean' || typeof row.ts !== 'number' || !Number.isFinite(row.ts)))) throw new Error('备份讨伐记录格式无效');
    if (s.storyTasks != null && (!object(s.storyTasks) || Object.keys(s.storyTasks).some(k => !k || k.length > 160 ||
        !object(s.storyTasks[k]) || typeof s.storyTasks[k].targetPointId !== 'string' ||
        !['active', 'done'].includes(s.storyTasks[k].state)))) throw new Error('备份故事任务格式无效');
    if (s.friends != null && (!object(s.friends) || Object.keys(s.friends).some(k => !k || k.length > 160 ||
        !object(s.friends[k]) || typeof s.friends[k].id !== 'string' ||
        (s.friends[k].strength != null && (typeof s.friends[k].strength !== 'number' || !Number.isFinite(s.friends[k].strength) || s.friends[k].strength < 0))))) throw new Error('备份好友 NPC 格式无效');
    if (s.companion != null && typeof s.companion !== 'string') throw new Error('备份同行 NPC 格式无效');
    if (s.attributeBonus != null && (typeof s.attributeBonus !== 'number' || !Number.isFinite(s.attributeBonus) || s.attributeBonus < 0)) throw new Error('备份奖励属性点格式无效');
    if (s.pointsDB.some(p => !object(p) || !normalizePoint(p))) throw new Error('备份含无效地点坐标');
    if (s.checkins.some(c => !object(c) || typeof c.pointId !== 'string' || typeof c.name !== 'string' || !Number.isFinite(c.ts) || !Number.isFinite(c.reward))) throw new Error('备份含无效签到记录');
    if (envelope.media.length > MAX_MEDIA) throw new Error('备份照片数量超出限制');
    const ids = new Set();
    envelope.media.forEach(m => {
      if (!object(m) || typeof m.id !== 'string' || !m.id || m.id.length > 120 || ids.has(m.id) || !['photo', 'avatar', 'cover'].includes(m.kind) || !/^image\/(jpeg|png|webp)$/.test(m.mime) || typeof m.dataUrl !== 'string' || m.dataUrl.length > MAX_DATA_URL || !m.dataUrl.startsWith('data:' + m.mime + ';base64,') || !/^[A-Za-z0-9+/]+={0,2}$/.test(m.dataUrl.split(',')[1] || '')) throw new Error('备份含无效图片数据');
      ids.add(m.id);
    });
    const covers = new Set(envelope.media.filter(m => m.kind === 'cover').map(m => m.id));
    for (const p of s.pointsDB) {
      if (!p.custom || !p.coverId) continue;
      if (!covers.delete(p.coverId)) throw new Error('备份缺少自建地点照片或照片引用重复，已保留本机数据');
    }
    const refs = [...s.checkins, ...Object.values(s.souvenirs)].filter(row => row && row.photoId).map(row => row.photoId);
    if (s.profile && typeof s.profile.avatar === 'string' && s.profile.avatar.startsWith('media:')) refs.push(s.profile.avatar.slice(6));
    if (refs.some(id => !ids.has(id))) throw new Error('备份缺少打卡或头像关联的照片，已保留本机数据');
    return true;
  }
  function prepareIncoming(envelope) {
    validateEnvelope(envelope);
    const source = clone(envelope);
    const metadata = source.media.map(m => {
      const old = Array.isArray(source.state.media) ? source.state.media.find(old => old.id === m.id) : null;
      return { ...m, pointId: old && old.pointId || '', caption: old && old.caption || '' };
    });
    const incoming = migrate({ ...source.state, media: metadata });
    incoming.cloud = normalizeCloud({ ...incoming.cloud, token: state.cloud.token, baseUrl: state.cloud.baseUrl, space: state.cloud.space, enabled: state.cloud.enabled });
    return incoming;
  }
  function importBackup(envelope) {
    const incoming = prepareIncoming(envelope);
    if (envelope.media.length) throw new Error('带照片的备份请使用异步恢复接口');
    if (!save(incoming)) throw new Error('恢复失败，本地存储空间不足'); state = incoming; photoReady.clear(); return state;
  }
  async function importBackupAsync(envelope) {
    const incoming = prepareIncoming(envelope), oldIds = state.media.map(m => m.id), staged = [], remap = new Map();
    try {
      for (const m of envelope.media) {
        const id = 'restored-' + uid(); remap.set(m.id, id);
        await idbPut({ id, kind: m.kind, mime: m.mime, dataUrl: m.dataUrl, createdAt: m.createdAt }); staged.push(id);
      }
      incoming.media.forEach(m => { m.id = remap.get(m.id) || m.id; });
      for (const point of [...incoming.pointsDB, ...Object.values(incoming.social.savedPoints)]) {
        if (point.coverId) point.coverId = remap.get(point.coverId) || '';
      }
      const rewrite = row => { if (row && row.photoId) row.photoId = remap.get(row.photoId) || row.photoId; };
      incoming.checkins.forEach(rewrite); Object.values(incoming.visited).forEach(rewrite); Object.values(incoming.souvenirs).forEach(rewrite); Object.values(incoming.achievement.visited).forEach(rewrite);
      for (const [before, after] of remap) if (hasOwn(incoming.achievement.usedPhotos, before)) incoming.achievement.usedPhotos[after] = true;
      if (incoming.profile.avatar.startsWith('media:')) incoming.profile.avatar = 'media:' + (remap.get(incoming.profile.avatar.slice(6)) || incoming.profile.avatar.slice(6));
      incoming.revision = (Number(state.revision) || 0) + 1;
      if (!save(incoming)) throw new Error('恢复失败，本地存储空间不足');
      state = incoming; photoReady.clear();
      oldIds.forEach(id => idbDelete(id).catch(() => {}));
      return state;
    } catch (err) { await Promise.all(staged.map(id => idbDelete(id).catch(() => {}))); throw err; }
  }
  function clearHistory() {
    const remove = state.media.filter(m => m.kind === 'photo').map(m => m.id);
    transaction(s => { s.checkins = []; s.visited = {}; s.badges = []; s.souvenirs = {}; s.codexClaimed = {}; s.expeditionClaimed = {}; s.daily = { date: '', awarded: {} }; s.points = 0; s.experience = 0; s.attributes = zeroAttributes(); s.shopOwned = {}; s.shopEquipped = emptyShopEquipped(); s.totalCheckins = 0; s.streak = { count: 0, last: 0 }; s.achievement = defaultAchievement(); s.legacyBadges = []; s.legacySouvenirs = {}; s.social.posts = []; s.social.likes = {}; s.battle = null; s.bossAttempts = {}; s.bossClaimed = {}; s.bossCooldown = {}; s.huntLog = []; s.storyTasks = {}; s.friends = {}; s.companion = ''; s.attributeBonus = 0; s.npcTalks = {}; s.luckEventAt = 0; s.luckEventLog = []; s.media = s.media.filter(m => m.kind !== 'photo'); });
    photoReady.clear(); remove.forEach(id => idbDelete(id).catch(() => {}));
  }

  global.Store = { get state() { return state; }, CAT, ATTRIBUTE_KEYS, SHOP_KINDS, save, reset, defaultState, normalizePoint, normalizeMedia,
    clearHistory, initializeCatalog, reseedFromCatalog, replaceNearbyPoints, archivePoint, addPoint, saveCustomPoint, uid, transaction, runExclusive,
    authorizePhoto, isPhotoReady, consumePhoto, saveMedia, getMedia, getMediaData, removeMedia, setProfile, setCloud,
    updateCloudStatus, setDiscovery, mergeArrivalVisits, exportBackup, exportBackupAsync, importBackup, importBackupAsync };
})(window);
