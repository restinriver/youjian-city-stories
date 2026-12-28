/* ========== rewards.js · 照片打卡金币 / 经验 / 冒险者等级 / 连签 / 图鉴册 / 地点专属纪念章 ========== */
(function (global) {
  const store = global.Store;
  const COOLDOWN = 24 * 3600 * 1000;
  const own = (obj, key) => obj && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const count = value => Number.isFinite(value) ? Math.max(0, value) : 0;
  const hasPhoto = row => !!row && typeof row.photoId === 'string' && !!row.photoId.trim() && row.photoVerified !== false;

  // 冒险者等级按经验计算；旧「按已收集地点纪念章数」的 8 级等级已退役。
  const ADVENTURER_LEVELS = [
    { lv: 1, min: 0 },
    { lv: 2, min: 50 },
    { lv: 3, min: 150 },
    { lv: 4, min: 300 },
    { lv: 5, min: 500 }
  ];
  const FIRST_PHOTO_EXP = 10;
  const DAILY_ALL_EXP = 10;

  // 图标统一用 PixelIcons 的 key（与 Store.CAT 同源），由 js/pixel-icons.js 映射到像素 PNG。
  const THEME_ICON = Object.keys(store.CAT).reduce((map, cat) => { map[cat] = store.CAT[cat].icon; return map; }, {});

  const CODEX_CATS = Object.keys(THEME_ICON).filter(cat => cat !== '打卡');
  const CODEX_REWARD = 50;

  // 异世界地图 / NPC 讨伐：全部数值集中在这里，均可调整。
  const OTHERWORLD_RULES = {
    attributeWeights: { atk: 2, def: 1, luck: 3 },
    blindRandomPerLuck: 2,
    hintBaseRate: 0.5, hintPerLuck: 0.05, hintMaxRate: 0.95,
    bossSmallMinutes: [10, 20, 30, 45], bossBigMinutes: 90,
    bossStrengthDivisor: 5,
    bossAttemptStep: 0.1, bossCoefficientCap: 2.0, bossAttributeScale: 0.2,
    bossCooldownHoursDivisor: 5,
    lossPenaltyRate: 0.1, lossPenaltyMin: 5,
    partnerStrength: 10,
    storyReward: { coins: 30, exp: 10, attrPoints: 1 },
    smallBossReward: { coins: 50, exp: 20, attrPoints: 1 },
    bigBossReward: { coins: 200, exp: 50, attrPoints: 2 },
    huntLogLimit: 100,
    npcMax: 160,
    npcTypeWeights: { passerby: 60, task: 30, friend: 10 },
    bossCount: 5,
    otherworldPointCount: 80,
    otherworldPointRadius: 5000,
    otherworldSpawnRadius: 4900,
    otherworldAvoidMin: 60,
    luckEventChanceBase: 0.05, luckEventChancePerLuck: 0.01, luckEventChanceMax: 0.30,
    luckEventGoodRateBase: 0.5, luckEventGoodRatePerLuck: 0.03, luckEventGoodRateMax: 0.95,
    luckEventCooldownMs: 60000, luckEventLogLimit: 50
  };

  // 异世界 10 类别的异世界叫法（只用于异世界地图 / 文案展示，存储仍用原类别 key）。
  const OTHERWORLD_CAT_NAMES = {
    '景点': '奇境', '美食': '炉火', '运动': '试炼', '学习': '秘典', '购物': '集市',
    '咖啡': '茶馆', '文化': '遗迹', '娱乐': '游宴', '交通': '驿道', '自然': '灵林'
  };
  // 异世界打卡点图钉：10 类各一枚专版像素图钉，不与现实地图共用分类图标。
  const OTHERWORLD_CAT_ICONS = {
    '景点': 'ow-pin-scenic', '美食': 'ow-pin-food', '运动': 'ow-pin-sport', '学习': 'ow-pin-study',
    '购物': 'ow-pin-shopping', '咖啡': 'ow-pin-coffee', '文化': 'ow-pin-culture',
    '娱乐': 'ow-pin-fun', '交通': 'ow-pin-transit', '自然': 'ow-pin-nature'
  };
  // 架空地名素材：前缀 + 类别后缀，确定性地拼成「霜语林」「风渡岭」这类名字。
  const OW_NAME_PREFIX = [
    '霜语', '风渡', '月见', '雾隐', '星落', '绯云', '苍岚', '白露', '幽篁', '赤羽',
    '银霜', '琥珀', '青苔', '流萤', '雪岭', '暮光', '晨星', '翠微', '寒松', '碧泉',
    '龙眠', '狮心', '黑曜', '琉璃', '流光', '云栖', '夜歌', '松风', '冰澌', '火种',
    '白鸦', '金穗', '暮雨', '风铃', '月桂', '紫杉', '灰烬', '翠羽', '霜叶', '雾凇',
    '玄霜', '青冥', '绛雪', '云岫', '扶摇', '听澜', '栖烟', '绛霄', '素月', '凌波',
    '孤鸿', '霁月', '松萝', '玉衡', '瑶光', '天枢', '玄冥', '赤霄', '紫微', '青鸾',
    '白泽', '墨羽', '霜华', '露白', '星垂', '雪晴', '风荷', '鹿鸣', '鹤归', '竹影',
    '梅影', '兰舟', '桂魄', '杏雨', '柳烟', '莲舟', '苇渡', '流霜', '惊鸿', '漱玉'
  ];
  const OW_NAME_SUFFIX = {
    '景点': ['林', '岭', '遗迹', '神殿', '浮岛', '洞窟', '秘境', '祠堂', '碑林', '石林', '云峰', '花谷'],
    '美食': ['炉', '灶', '酒馆', '面包房', '蜜坊', '宴厅', '烤坊', '汤屋', '茶楼', '饭庄', '食铺', '糖坊'],
    '运动': ['竞技场', '试炼场', '靶场', '赛场', '武馆', '斗技台', '演武场', '跑马场', '射箭场', '擂台', '角力场', '攀岩壁'],
    '学习': ['图书馆', '书院', '星台', '藏经阁', '学舍', '观测塔', '典籍楼', '炼丹房', '天文台', '讲学堂', '魔法塔', '抄经阁'],
    '购物': ['集市', '商会', '摊位', '杂货铺', '铁匠铺', '商铺', '百货阁', '药材铺', '布庄', '首饰铺', '拍卖行', '旧物摊'],
    '咖啡': ['茶馆', '泉水', '咖啡屋', '歇脚亭', '茶亭', '酿酒坊', '果饮铺', '奶霜店', '甜点屋', '炉边座', '温泉馆', '蜂蜜吧'],
    '文化': ['剧场', '画廊', '博物馆', '遗迹', '吟游台', '钟楼', '皮影馆', '木偶戏台', '雕塑园', '古籍斋', '乐坊', '面具铺'],
    '娱乐': ['酒宴厅', '游艺场', '谜屋', '舞池', '赌坊', '灯会', '戏剧院', '水上游园', '烟花台', '杂耍场', '棋馆', '游园会'],
    '交通': ['驿站', '码头', '渡口', '飞艇坪', '马路', '城门', '马车行', '索道站', '渡船坞', '关隘', '石桥', '驿亭'],
    '自然': ['森林', '山谷', '湖畔', '草原', '瀑布', '丘陵', '花海', '竹海', '溪谷', '温泉', '峭壁', '溪流']
  };
  const OW_CAT_DESC = {
    '景点': '迷雾深处浮现的奇景与古老遗迹。', '美食': '炉火不灭，飘着烤肉与麦酒香气。',
    '运动': '勇者磨炼身手、比试武艺的试炼之所。', '学习': '法师与学者抄录秘典的静谧之地。',
    '购物': '商队与冒险者交换奇珍异宝的集市。', '咖啡': '旅人歇脚、交换消息的暖灯小屋。',
    '文化': '吟游诗人与匠人留下故事的地方。', '娱乐': '灯火通明的游宴与夜间游乐场。',
    '交通': '连接王国各处的驿道与渡口。', '自然': '精灵守护的森林、山谷与清泉。'
  };

  // 异界远征：10 类别 = 10 章 = 10 册异世界图鉴；第一版只开「景点」章。
  const EXPEDITION_OPEN_CATS = ['景点'];
  const EXPEDITION_REWARD = OTHERWORLD_RULES.bigBossReward.coins;
  const EXPEDITION_EXP = OTHERWORLD_RULES.bigBossReward.exp;

  // 异世界图鉴：独立于「图鉴册」的第二套收集——每个地点首次照片打卡得一只异世界生物；
  // 同地点固定同种（按地点 id 派生）；10 类别 = 10 册，第一版只做「景点」册。
  // 不另落进度字段：已得 / 未得全部从照片打卡事实派生。
  const OTHERWORLD_OPEN_CATS = ['景点'];
  const OTHERWORLD_SPECIES = [
    { id: 'slime', name: '雾光史莱姆', icon: 'slime' },
    { id: 'sprite', name: '星火妖精', icon: 'fairy' },
    { id: 'golem', name: '苔岩地精', icon: 'rock' },
    { id: 'moth', name: '夜光妖蛾', icon: 'butterfly' },
    { id: 'griffin', name: '铁羽狮鹫', icon: 'eagle' },
    { id: 'treant', name: '古木树灵', icon: 'category-nature' },
    { id: 'fox', name: '炽焰灵狐', icon: 'fox' },
    { id: 'wisp', name: '霜语幽光', icon: 'snowflake' },
    { id: 'beast', name: '雷纹角兽', icon: 'lightning' },
    { id: 'cat', name: '月影猫妖', icon: 'cat' },
    { id: 'beetle', name: '晶甲圣甲虫', icon: 'beetle' },
    { id: 'bird', name: '风铃青鸟', icon: 'bird' }
  ];

  function codexEmblem(cat) {
    return { id: 'codex:' + cat, name: cat + '册徽', icon: THEME_ICON[cat] || 'pin' };
  }

  function otherworldCatName(cat) { return OTHERWORLD_CAT_NAMES[cat] || cat; }
  function otherworldPinIcon(cat) { return OTHERWORLD_CAT_ICONS[cat] || 'pin'; }
  function otherworldPointsOf(s) {
    return (Array.isArray(s && s.pointsDB) ? s.pointsDB : []).filter(p => p && p.world === 'otherworld');
  }
  function otherworldPointsFor(points, cat) {
    return (Array.isArray(points) ? points : []).filter(p => p && p.world === 'otherworld' && p.cat === cat);
  }

  // 确定性伪随机：同区同种子 → 同坐标 / 同名字 / 同顺序。
  function seededRandom(seed) {
    let t = (seed >>> 0) || 1;
    return function () {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }
  function geoDistanceMeters(a, b) {
    if (global.Geo && typeof global.Geo.distanceMeters === 'function') return global.Geo.distanceMeters(a, b);
    const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 6371000 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }
  function otherworldAnchor(center) {
    const lat = Math.round(Number(center.lat) * 1000) / 1000;
    const lng = Math.round(Number(center.lng) * 1000) / 1000;
    return { lat, lng, key: lat.toFixed(3) + ',' + lng.toFixed(3) };
  }
  // 在 5 km 内按 10 类别各 8 个生成 80 个异世界打卡点；避开现实 POI 与自建点。
  function generateOtherworldPoints(center, blockers) {
    const anchor = otherworldAnchor(center);
    const seedKey = 'ow:' + anchor.key;
    const rng = seededRandom(fnv1a(seedKey));
    const avoid = (Array.isArray(blockers) ? blockers : []).filter(p => p && p.world !== 'otherworld' &&
      Number.isFinite(p.lat) && Number.isFinite(p.lng));
    const cats = CODEX_CATS;
    const perCat = Math.floor(OTHERWORLD_RULES.otherworldPointCount / cats.length);
    const extra = OTHERWORLD_RULES.otherworldPointCount - perCat * cats.length;
    const spawnRadius = OTHERWORLD_RULES.otherworldSpawnRadius;
    const cosLat = Math.cos(anchor.lat * Math.PI / 180) || 1;
    const usedNames = new Set();
    const out = [];
    let idx = 0;
    cats.forEach((cat, ci) => {
      const count = perCat + (ci < extra ? 1 : 0);
      for (let k = 0; k < count; k += 1) {
        let lat = anchor.lat, lng = anchor.lng, placed = false;
        for (let attempt = 0; attempt < 500; attempt += 1) {
          const dist = Math.sqrt(rng()) * spawnRadius;
          const ang = rng() * Math.PI * 2;
          lat = anchor.lat + (dist * Math.cos(ang)) / 110540;
          lng = anchor.lng + (dist * Math.sin(ang)) / (111320 * cosLat);
          const candidate = { lat, lng };
          const blocked = avoid.some(p => geoDistanceMeters(candidate, p) <= Math.max(OTHERWORLD_RULES.otherworldAvoidMin, Number(p.radius) || 0));
          if (!blocked) { placed = true; break; }
        }
        if (!placed) { /* 极端密集区域：保留最后一个候选，仍保证 80 个 */ }
        let name = '';
        for (let n = 0; n < 80; n += 1) {
          const prefix = OW_NAME_PREFIX[Math.floor(rng() * OW_NAME_PREFIX.length)];
          const suffixes = OW_NAME_SUFFIX[cat] || OW_NAME_SUFFIX['景点'];
          const suffix = suffixes[Math.floor(rng() * suffixes.length)];
          const candidate = prefix + suffix;
          if (!usedNames.has(candidate)) { usedNames.add(candidate); name = candidate; break; }
        }
        if (!name) { name = (OW_NAME_PREFIX[idx % OW_NAME_PREFIX.length] || '霜语') + (OW_NAME_SUFFIX[cat][0] || '林') + (idx + 1); usedNames.add(name); }
        const radius = 70 + (idx % 3) * 10;
        const reward = 14 + (idx % 5) * 2;
        out.push({
          id: 'ow-' + fnv1a(seedKey).toString(36) + '-' + String(idx).padStart(2, '0'),
          name, cat, desc: OW_CAT_DESC[cat] || '异世界中的一处打卡点。',
          lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)),
          radius, reward, address: '', real: false, world: 'otherworld',
          source: '异世界', coordinateSystem: 'WGS84', generated: true
        });
        idx += 1;
      }
    });
    return out;
  }
  // 生成入口：定位 / 联网刷新之后调用；同区同结果，已有同区点位固定不重随。
  function ensureOtherworldPoints(center) {
    if (!validLocation(center)) throw new Error('需要有效定位后才能生成异世界打卡点');
    const s = store.state;
    const existing = otherworldPointsOf(s);
    if (existing.length === OTHERWORLD_RULES.otherworldPointCount) {
      const centroid = existing.reduce((acc, p) => ({ lat: acc.lat + p.lat / existing.length, lng: acc.lng + p.lng / existing.length }), { lat: 0, lng: 0 });
      if (geoDistanceMeters(center, centroid) <= 500) return existing.map(p => ({ ...p }));
    }
    const fresh = generateOtherworldPoints(center, Array.isArray(s.pointsDB) ? s.pointsDB : []);
    store.transaction(draft => {
      const keep = (Array.isArray(draft.pointsDB) ? draft.pointsDB : []).filter(p => p.world !== 'otherworld');
      draft.pointsDB = keep.concat(fresh);
    });
    return otherworldPointsOf(store.state).map(p => ({ ...p }));
  }

  // 异世界商店：第一版 3 件纯外观（称号 / 头像框），无属性、不抽奖、不退款。
  const SHOP_ITEMS = [
    { id: 'title:apprentice-mage', kind: 'title', kindName: '称号', name: '见习魔法师', label: '称号「见习魔法师」', icon: 'wizard', price: 50 },
    { id: 'title:dragon-slayer', kind: 'title', kindName: '称号', name: '屠龙者', label: '称号「屠龙者」', icon: 'dragon', price: 200 },
    { id: 'frame:stardust', kind: 'frame', kindName: '头像框', name: '星尘', label: '头像框「星尘」', icon: 'sparkle', price: 80 }
  ];
  const SHOP_KINDS = store.SHOP_KINDS;

  // ---------- 异世界 NPC 本地确定性模板（同地点同文，无 AI、不联网） ----------
  const NPC_TYPE_NAMES = { passerby: '路人', task: '任务 NPC', friend: '好友 NPC' };
  const NPC_SURNAMES = ['风', '林', '星', '雾', '月', '石', '焰', '霜', '叶', '岚', '灯', '歌'];
  const NPC_TITLES = ['旅人', '药师', '铁匠', '吟游诗人', '占星师', '守卫', '信使', '园丁', '学徒', '酒客'];
  const NPC_IDENTITIES = {
    passerby: ['流浪旅人', '行脚商人', '酒馆常客', '牧羊人', '巡游乐师'],
    task: ['公会委托人', '药师学徒', '城堡书记官', '巡林人', '钟楼守夜人'],
    friend: ['见习骑士', '吟游诗人', '星象学徒', '篝火厨师', '草药师']
  };
  const NPC_BACKGROUNDS = {
    passerby: [
      '常年背着行囊在「{place}」附近游荡，熟知每一条小路的风向。',
      '从遥远的王国一路走来，在「{place}」歇脚，喜欢和过路人交换消息。',
      '在「{place}」守着一间小小的杂货摊，见惯了来来往往的冒险者。'
    ],
    task: [
      '总是替冒险者公会收集各地的见闻，对「{place}」的传闻格外上心。',
      '在「{place}」研究古老的配方，需要有人替自己跑一趟远路。',
      '负责记录「{place}」附近发生的大小事，手里总攥着一卷羊皮纸。'
    ],
    friend: [
      '曾与许多旅人结伴同行，如今在「{place}」等待一位值得托付后背的伙伴。',
      '在「{place}」磨练自己的技艺，盼着有一天能和人并肩讨伐强敌。',
      '喜欢听「{place}」的风声，也愿意把一路上的故事讲给朋友听。'
    ]
  };
  const NPC_CHAT_LINES = [
    '「{place}的风，比地图上画的还要近。」',
    '「走过的地方，都会在异世界留下名字。」',
    '「旅人，在「{place}」歇一歇脚再上路吧。」',
    '「今晚的酒馆会讲起你在「{place}」的故事。」',
    '「前面的路不难走，只要别急着赶路。」',
    '「你听见了吗？「{place}」的钟声在雾里回荡。」',
    '「这一带的灯火，是给夜行的旅人留的。」',
    '「异世界的地图会变，但「{place}」一直在这里。」'
  ];
  const NPC_TASK_LINES = [
    '「我在找一张照片：去「{place}」打一次卡，带回来给我看看。」',
    '「听说「{place}」最近有新的风景，替我去拍一张照片吧。」',
    '「若你愿意去「{place}」完成一次照片打卡，我们就交个朋友。」',
    '「公会悬赏里写着「{place}」的奇景，替我去留下一张照片吧。」',
    '「旅人，帮我到「{place}」看一眼吧，拍张照片带回来就好。」',
    '「风捎来消息说「{place}」有异动，去那里打卡确认一下吧。」'
  ];
  const NPC_FRIEND_LINES = [
    '「你回来了！以后的路，我可以陪你走一段。」',
    '「照片我看到了。下次讨伐 BOSS，记得叫上我。」',
    '「有你在身边，再长的路也不觉得累了。」',
    '「「{place}」的风景我也想去看看，下次一起出发吧。」',
    '「背靠背的时候，连雾里的影子都不怕了。」',
    '「同行路上，我会把伙伴的力量借给你。」'
  ];
  const BOSS_TEMPLATES = [
    { kind: 'big', name: '关隘巨龙', intro: '盘踞在「{place}」天空之上的古龙，守护着整个奇境的关隘。',
      lines: ['「点亮了全部节点的人，才有资格站在我面前。」', '「你的脚步惊醒了沉睡的雾。」', '「勇气可嘉，但愿你的剑更锋利。」', '「让我看看你走过的每一处奇境。」'] },
    { kind: 'small', name: '迷雾史莱姆王', intro: '由「{place}」的雾气凝成的史莱姆之王，黏人又难缠。',
      lines: ['「咕噜……先过我这关再说。」', '「雾越浓，我越强。」', '「咕噜噜，你又来送金币了吗？」', '「别小看一滩雾。」'] },
    { kind: 'small', name: '苔岩巨像', intro: '「{place}」遗迹深处苏醒的苔岩守望者，沉默而坚硬。',
      lines: ['「石头的耐心，比你的脚步更长。」', '「苔藓之下，是千年的誓言。」', '「动摇的只会是你。」', '「再来，也一样。」'] },
    { kind: 'small', name: '夜羽妖蛾', intro: '只在「{place}」夜色中现身的妖蛾，翅上带着星光。',
      lines: ['「夜色里，没有人能看清我的强度。」', '「你看见的，只是我的影子。」', '「星光会为我指路。」', '「嘘，别惊动夜色。」'] },
    { kind: 'small', name: '铁羽狮鹫', intro: '在「{place}」高空盘旋的狮鹫，铁羽如刃。',
      lines: ['「风告诉我，你还没准备好。」', '「想飞，就先学会站稳。」', '「我的羽毛比你的剑更硬。」', '「来，让我看看你的胆量。」'] }
  ];
  const NPC_LINES = NPC_CHAT_LINES.map(line => line.replace(/\{place\}/g, '这里'));
  const NPC_STORY_LINES = NPC_TASK_LINES;

  // 异世界图鉴：独立于「图鉴册」的第二套收集——每个地点首次照片打卡得一只异世界生物；

  function shopItem(id) {
    return SHOP_ITEMS.find(item => item.id === id) || null;
  }

  // 商店视图：列表（含已购 / 已装备 / 是否买得起）、已购、已装备（称号 / 头像框各至多 1 件）。
  function shopStatus(s = store.state) {
    const src = s && typeof s === 'object' ? s : {};
    const ownedMap = object(src.shopOwned) ? src.shopOwned : {};
    const equippedMap = object(src.shopEquipped) ? src.shopEquipped : {};
    const coins = count(src.points);
    const items = SHOP_ITEMS.map(item => {
      const owned = Object.prototype.hasOwnProperty.call(ownedMap, item.id);
      return { ...item, owned, equipped: owned && equippedMap[item.kind] === item.id, affordable: coins >= item.price };
    });
    const owned = items.filter(item => item.owned).map(item => item.id);
    const equipped = {};
    SHOP_KINDS.forEach(kind => { equipped[kind] = items.find(item => item.kind === kind && item.equipped) || null; });
    return { coins, items, owned, equipped };
  }

  // 「升级前金币」摘要：当前金币 + 商店已消费金额（已购外观原价）− 新版玩法累计所得金币。
  // 商店消费只减少 points、不减少 achievement.points，加回消费额可避免摘要缩水或被隐藏。
  function legacyPoints(s = store.state) {
    const src = s && typeof s === 'object' ? s : {};
    const owned = object(src.shopOwned) ? src.shopOwned : {};
    const spent = SHOP_ITEMS.reduce((sum, item) => sum + (own(owned, item.id) ? item.price : 0), 0);
    const achievement = object(src.achievement) ? src.achievement : {};
    return Math.max(0, count(src.points) + spent - count(achievement.points));
  }

  // 购买：扣金币并记为已购；金币不足 / 重复购买 / 未知商品都拒绝，不扣币。
  function buyShopItem(id) {
    const item = shopItem(id);
    if (!item) throw new Error('商店里没有这件外观');
    if (typeof store.transaction !== 'function') throw new Error('商店服务尚未就绪，请刷新后重试');
    return store.transaction(draft => {
      const s = draft || store.state;
      const owned = object(s.shopOwned) ? { ...s.shopOwned } : {};
      if (Object.prototype.hasOwnProperty.call(owned, item.id)) throw new Error('已拥有该外观，无需重复购买');
      const coins = count(s.points);
      if (coins < item.price) throw new Error(`金币不足，还差 ${item.price - coins} 金币`);
      owned[item.id] = Date.now();
      s.shopOwned = owned;
      s.points = coins - item.price;
      return shopStatus(s);
    });
  }

  // 装备外观：必须已购；同类（称号 / 头像框）互相替换，互不影响。
  function equipShopItem(id) {
    const item = shopItem(id);
    if (!item) throw new Error('商店里没有这件外观');
    if (typeof store.transaction !== 'function') throw new Error('商店服务尚未就绪，请刷新后重试');
    return store.transaction(draft => {
      const s = draft || store.state;
      const owned = object(s.shopOwned) ? s.shopOwned : {};
      if (!Object.prototype.hasOwnProperty.call(owned, item.id)) throw new Error('尚未拥有该外观，请先购买');
      const equipped = object(s.shopEquipped) ? { ...s.shopEquipped } : {};
      equipped[item.kind] = item.id;
      s.shopEquipped = equipped;
      return shopStatus(s);
    });
  }

  function fnv1a(value) {
    let h = 2166136261;
    for (const c of String(value || '')) {
      h ^= c.codePointAt(0);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function souvenirCode(id) {
    return 'EXP-' + fnv1a(id).toString(36).toUpperCase().padStart(6, '0');
  }

  // 异世界生物：同地点固定同种，只按地点 id 派生（与地点名、类别无关）。
  function otherworldCreature(pointId) {
    const species = OTHERWORLD_SPECIES[fnv1a(pointId) % OTHERWORLD_SPECIES.length];
    return { id: species.id, name: species.name, icon: species.icon };
  }

  function prizeFor(point) {
    const cat = point.cat || '打卡';
    return {
      id: 'souvenir:' + point.id,
      name: (point.name || '打卡点') + ' · 纪念章',
      icon: THEME_ICON[cat] || 'pin',
      color: (store.CAT[cat] || store.CAT['打卡']).color,
      code: souvenirCode(point.id),
      assetKey: 'souvenir:' + point.id,
      rewardPoints: point.reward || 0
    };
  }

  // 某类别册全集：当前地点库该类别 real 地点（随地点库重算，不手写名单）。
  function realPointsFor(points, cat) {
    return points.filter(p => p && p.real === true && p.cat === cat);
  }
  // 照片打卡事实：地点纪念章有照片，或地点到访有照片（两种历史口径的并集）。
  function photoLit(souvenirs, visited, pointId) {
    return hasPhoto(own(souvenirs, 'souvenir:' + pointId)) || hasPhoto(own(visited, pointId));
  }

  // ---------- 异世界地图：属性强度 / NPC 派生 / BOSS / 战斗 / 故事任务 ----------
  function isRealPoint(p) { return !!p && p.real === true && typeof p.id === 'string' && p.id; }
  function realPointsOf(s) { return (Array.isArray(s && s.pointsDB) ? s.pointsDB : []).filter(isRealPoint); }

  // 属性强度 = 攻×权重 + 防×权重 + 运×权重；同行好友 NPC 把伙伴强度加到属性强度上。
  function attributeStrength(s = store.state) {
    const src = object(s) ? s : {};
    const attrs = attrValues(src);
    const w = OTHERWORLD_RULES.attributeWeights;
    const base = attrs.atk * w.atk + attrs.def * w.def + attrs.luck * w.luck;
    const friendMap = object(src.friends) ? src.friends : {};
    const companionId = typeof src.companion === 'string' && Object.prototype.hasOwnProperty.call(friendMap, src.companion) ? src.companion : '';
    const friend = companionId ? friendMap[companionId] : null;
    const rawStrength = friend && Number.isFinite(Number(friend.strength)) ? Number(friend.strength) : OTHERWORLD_RULES.partnerStrength;
    const companionStrength = friend ? Math.max(0, rawStrength) : 0;
    return { atk: attrs.atk, def: attrs.def, luck: attrs.luck, base,
      attributeStrength: base, companion: companionId, companionStrength, total: base + companionStrength };
  }

  // NPC 类型：按地点 id 哈希分 路人 60% / 任务 30% / 好友 10%（BOSS 另算）。
  function npcTypeFor(pointId) {
    const w = OTHERWORLD_RULES.npcTypeWeights;
    const roll = fnv1a('npc-type:' + pointId) % (w.passerby + w.task + w.friend);
    if (roll < w.passerby) return 'passerby';
    if (roll < w.passerby + w.task) return 'task';
    return 'friend';
  }
  function rotateLines(pool, salt, place) {
    const src = Array.isArray(pool) && pool.length ? pool : [''];
    const size = Math.min(5, Math.max(3, 3 + (Math.abs(salt) % 3)));
    const count = Math.min(size, src.length);
    const start = Math.abs(salt >>> 4) % src.length;
    const out = [];
    for (let i = 0; i < count; i += 1) out.push(src[(start + i) % src.length].replace(/\{place\}/g, place));
    return out;
  }
  function storyTargetFor(npc, s) {
    const candidates = otherworldPointsOf(s).filter(p => p.id !== npc.pointId);
    if (!candidates.length) return npc.pointId;
    return candidates[fnv1a('npc-task:' + npc.id) % candidates.length].id;
  }
  function deriveNpc(point, index, s) {
    const pointId = point.id, salt = fnv1a('npc:' + pointId);
    const type = npcTypeFor(pointId);
    const surname = NPC_SURNAMES[salt % NPC_SURNAMES.length];
    const title = NPC_TITLES[Math.floor(salt / NPC_SURNAMES.length) % NPC_TITLES.length];
    const name = surname + title + '·' + (salt % 97 + 1);
    const place = point.name || '未命名地点';
    const typeName = NPC_TYPE_NAMES[type];
    const identities = NPC_IDENTITIES[type] || NPC_IDENTITIES.passerby;
    const role = identities[(salt >>> 3) % identities.length];
    const bgPool = NPC_BACKGROUNDS[type] || NPC_BACKGROUNDS.passerby;
    const background = bgPool[(salt >>> 6) % bgPool.length].replace(/\{place\}/g, place);
    const intro = '身份：' + role + ' · ' + typeName + '。' + background;
    const npc = { id: 'npc:' + pointId, pointId, pointName: place, cat: point.cat || '打卡',
      lat: point.lat, lng: point.lng, radius: point.radius, name, type, typeName, role, intro, order: index };
    const targetId = storyTargetFor(npc, s || store.state);
    const target = otherworldPointsOf(s || store.state).find(p => p.id === targetId);
    const targetName = target ? target.name : place;
    const lines = {
      chat: rotateLines(NPC_CHAT_LINES, salt >>> 5, place),
      task: rotateLines(NPC_TASK_LINES, salt >>> 7, targetName),
      friend: rotateLines(NPC_FRIEND_LINES, salt >>> 9, place)
    };
    npc.lines = lines;
    npc.line = lines.chat[0] || '';
    npc.storyLine = lines.task[0] || '';
    return npc;
  }
  // 每个异世界打卡点 1 个 NPC（最多 160），位置 = 打卡点坐标；同地点同 id 同文案。
  function npcs(s = store.state) {
    return otherworldPointsOf(s).slice(0, OTHERWORLD_RULES.npcMax).map((p, i) => deriveNpc(p, i, s));
  }
  function npcForPoint(pointId, s = store.state) {
    const src = object(s) ? s : store.state;
    const list = otherworldPointsOf(src).slice(0, OTHERWORLD_RULES.npcMax);
    const index = list.findIndex(p => p.id === pointId);
    return index < 0 ? null : deriveNpc(list[index], index, src);
  }

  // 5 个 BOSS NPC 定点：景点章 1 大 4 小；按地点 id 哈希排序取前 5 个异世界景点，稳定不随增删抖动。
  function bossTemplatesFor() {
    return BOSS_TEMPLATES;
  }
  function bossNpcs(s = store.state) {
    const src = object(s) ? s : store.state;
    const points = otherworldPointsOf(src).filter(p => p.cat === '景点')
      .map(p => ({ p, rank: fnv1a('boss:' + p.id) }))
      .sort((a, b) => a.rank - b.rank || String(a.p.id).localeCompare(String(b.p.id)))
      .slice(0, OTHERWORLD_RULES.bossCount).map(row => row.p);
    return points.map((p, i) => {
      const tpl = BOSS_TEMPLATES[Math.min(i, BOSS_TEMPLATES.length - 1)];
      const kind = i === 0 ? 'big' : 'small';
      const minutes = kind === 'big' ? OTHERWORLD_RULES.bossBigMinutes :
        OTHERWORLD_RULES.bossSmallMinutes[Math.min(i - 1, OTHERWORLD_RULES.bossSmallMinutes.length - 1)];
      const kindName = kind === 'big' ? '大 BOSS NPC' : '小 BOSS NPC';
      const place = p.name || '未命名地点';
      const intro = '身份：' + kindName + ' · 守关者。' + String((tpl && tpl.intro) || '').replace(/\{place\}/g, place);
      const bossLines = ((tpl && Array.isArray(tpl.lines) && tpl.lines.length ? tpl.lines : [tpl && tpl.line || '']))
        .map(l => String(l || '').replace(/\{place\}/g, place));
      return {
        id: 'boss:' + p.id, pointId: p.id, pointName: place, cat: p.cat || '景点',
        chapter: p.cat || '景点', kind, kindName,
        name: kind === 'big' ? tpl.name : (tpl && tpl.name) || ('守关者' + i),
        line: bossLines[0] || '', intro, lines: { boss: bossLines }, lat: p.lat, lng: p.lng, radius: p.radius,
        baseMinutes: minutes,
        baseStrength: minutes / OTHERWORLD_RULES.bossStrengthDivisor,
        cooldownHours: minutes / OTHERWORLD_RULES.bossCooldownHoursDivisor
      };
    });
  }
  function bossForPoint(pointId, s = store.state) {
    return bossNpcs(s).find(b => b.pointId === pointId) || null;
  }
  function bossById(bossId, s = store.state) {
    return bossNpcs(s).find(b => b.id === bossId) || null;
  }
  function allNodesLit(s, cat) {
    const scope = otherworldPointsFor(Array.isArray(s && s.pointsDB) ? s.pointsDB : [], cat);
    if (!scope.length) return false;
    const souvenirs = object(s.souvenirs) ? s.souvenirs : {};
    const achievement = achievementFor(s);
    return scope.every(p => photoLit(souvenirs, achievement.visited, p.id));
  }
  function bossBattleNumbers(boss, s, attempts) {
    const coef = Math.min(OTHERWORLD_RULES.bossCoefficientCap, 1 + OTHERWORLD_RULES.bossAttemptStep * count(attempts));
    const strength = attributeStrength(s).total;
    return {
      attempts: count(attempts), coefficient: coef,
      effectiveStrength: boss.baseStrength * coef + Math.floor(strength * OTHERWORLD_RULES.bossAttributeScale),
      stayMinutes: boss.baseMinutes * coef,
      stayMs: Math.round(boss.baseMinutes * coef * 60000),
      cooldownHours: boss.cooldownHours * coef,
      cooldownMs: Math.round(boss.cooldownHours * coef * 3600 * 1000)
    };
  }
  function bossStatusFor(boss, s, now) {
    const src = object(s) ? s : store.state;
    const attemptsMap = object(src.bossAttempts) ? src.bossAttempts : {};
    const claimedMap = object(src.bossClaimed) ? src.bossClaimed : {};
    const cooldownMap = object(src.bossCooldown) ? src.bossCooldown : {};
    const attempts = count(own(attemptsMap, boss.id));
    const numbers = bossBattleNumbers(boss, src, attempts);
    const cooldownUntil = count(own(cooldownMap, boss.id));
    const unlocked = boss.kind === 'small' ? true : allNodesLit(src, boss.chapter);
    const defeated = !!own(claimedMap, boss.id);
    return { ...boss, ...numbers, unlocked, defeated, firstKillAvailable: !defeated,
      cooldownUntil, cooling: cooldownUntil > now, remainingCooldownMs: Math.max(0, cooldownUntil - now) };
  }
  // BOSS 列表（带次数 / 系数 / 有效强度 / 停留 / 冷却）；UI 盲打时不要展示有效强度。
  function bosses(s = store.state, now = Date.now()) {
    return bossNpcs(s).map(b => bossStatusFor(b, s, now));
  }
  function bossStatus(bossId, s = store.state, now = Date.now()) {
    const boss = bossById(bossId, s);
    return boss ? bossStatusFor(boss, s, now) : null;
  }

  // 盲打模糊提示：正确率 = 50% + 5%×运，封顶 95%；正确时按「属性强度（未含盲打随机）是否 ≥ BOSS 有效强度」给真话。
  function rngFrom(options) {
    return options && typeof options.rng === 'function' ? options.rng : Math.random;
  }
  function blindHint(bossId, options = {}) {
    const s = options.state || store.state;
    const boss = bossStatus(bossId, s, options.now == null ? Date.now() : options.now);
    if (!boss) throw new Error('找不到这个 BOSS NPC');
    const attrs = attrValues(s);
    const accuracy = Math.min(OTHERWORLD_RULES.hintMaxRate,
      OTHERWORLD_RULES.hintBaseRate + OTHERWORLD_RULES.hintPerLuck * attrs.luck);
    const rng = rngFrom(options);
    const roll = Number(rng());
    const truthWin = attributeStrength(s).total >= boss.effectiveStrength;
    const accurate = roll < accuracy;
    const predictedWin = accurate ? truthWin : !truthWin;
    return { bossId, text: predictedWin ? '感觉能打' : '悬', predictedWin, accurate, accuracy, truthWin };
  }

  function battleFromState(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if (typeof value.bossId !== 'string' || !value.bossId || typeof value.pointId !== 'string' || !value.pointId) return null;
    const keys = ['startedAt', 'endsAt', 'stayMs', 'coefficient', 'effectiveStrength', 'baseStrength', 'cooldownMs'];
    if (keys.some(k => !Number.isFinite(Number(value[k])) || Number(value[k]) < 0)) return null;
    const out = { bossId: value.bossId, pointId: value.pointId };
    keys.forEach(k => { out[k] = Number(value[k]); });
    return out;
  }
  function currentBattleView(s, now) {
    const b = battleFromState(s.battle);
    if (!b) return null;
    return { ...b, remainingMs: Math.max(0, b.endsAt - now), ready: now >= b.endsAt };
  }
  function battleStatus(options = {}) {
    const s = options.state || store.state;
    const now = options.now == null ? Date.now() : options.now;
    return currentBattleView(s, now);
  }

  // 开始挑战：记录本次系数与有效强度；不显示给玩家，停留到点后由 settleBattle 结算。
  function startBattle(bossId, options = {}) {
    if (typeof store.transaction !== 'function') throw new Error('战斗服务尚未就绪，请刷新后重试');
    return store.transaction(draft => {
      const s = draft || store.state;
      const now = options.now == null ? Date.now() : options.now;
      const rawBoss = bossById(bossId, s);
      if (!rawBoss) throw new Error('找不到这个 BOSS NPC');
      const boss = bossStatusFor(rawBoss, s, now);
      if (!boss.unlocked) throw new Error('点亮本章全部节点后才能挑战大 BOSS');
      if (boss.cooling) throw new Error('该 BOSS 冷却中，请稍后再来');
      if (currentBattleView(s, now)) throw new Error('已有进行中的挑战，请先完成或离开范围作废');
      const attempts = count(own(object(s.bossAttempts) ? s.bossAttempts : {}, boss.id));
      const numbers = bossBattleNumbers(rawBoss, s, attempts);
      s.battle = { bossId: boss.id, pointId: boss.pointId, startedAt: now, endsAt: now + numbers.stayMs,
        stayMs: numbers.stayMs, coefficient: numbers.coefficient,
        effectiveStrength: numbers.effectiveStrength, baseStrength: boss.baseStrength, cooldownMs: numbers.cooldownMs };
      return { ...currentBattleView(s, now), bossName: boss.name, kind: boss.kind, kindName: boss.kindName,
        pointName: boss.pointName, stayMinutes: numbers.stayMinutes };
    });
  }

  // 离开围栏：本次挑战作废，不增加挑战次数、不扣钱、不进冷却、不计讨伐记录。
  function cancelBattle(reason = 'left-range') {
    if (typeof store.transaction !== 'function') throw new Error('战斗服务尚未就绪，请刷新后重试');
    return store.transaction(draft => {
      const s = draft || store.state;
      if (!s.battle) return { cancelled: false, reason };
      const bossId = s.battle.bossId;
      s.battle = null;
      return { cancelled: true, bossId, reason };
    });
  }

  // 倒计时结束结算：有效属性强度 = 属性强度 + random(0, 运×2)；胜 ≥ BOSS 有效强度。
  function settleBattle(options = {}) {
    if (typeof store.transaction !== 'function') throw new Error('战斗服务尚未就绪，请刷新后重试');
    return store.transaction(draft => {
      const s = draft || store.state;
      const now = options.now == null ? Date.now() : options.now;
      const battle = battleFromState(s.battle);
      if (!battle) throw new Error('当前没有进行中的挑战');
      if (now < battle.endsAt) throw new Error('停留时间尚未结束，请继续留在围栏内');
      const boss = bossById(battle.bossId, s);
      if (!boss) throw new Error('找不到这个 BOSS NPC');
      const rng = rngFrom(options);
      const strength = attributeStrength(s);
      const blindBonus = Math.max(0, Number(rng())) * strength.luck * OTHERWORLD_RULES.blindRandomPerLuck;
      const playerStrength = strength.total + blindBonus;
      const win = playerStrength >= battle.effectiveStrength;
      const prevAttempts = count(own(object(s.bossAttempts) ? s.bossAttempts : {}, boss.id));
      const attempts = prevAttempts + 1;
      const a = achievementFor(s);
      const nextAttempts = { ...(object(s.bossAttempts) ? s.bossAttempts : {}), [boss.id]: attempts };
      s.bossAttempts = nextAttempts;
      s.battle = null;
      const reward = boss.kind === 'big' ? OTHERWORLD_RULES.bigBossReward : OTHERWORLD_RULES.smallBossReward;
      let firstKill = false, rewardCoins = 0, rewardExp = 0, rewardAttrPoints = 0, coinsLost = 0, chapterCleared = false;
      let cooldownUntil = 0;
      if (win) {
        const claimed = object(s.bossClaimed) ? s.bossClaimed : {};
        firstKill = !own(claimed, boss.id);
        if (firstKill) {
          s.bossClaimed = { ...claimed, [boss.id]: now };
          rewardCoins = reward.coins; rewardExp = reward.exp; rewardAttrPoints = reward.attrPoints;
          s.points = count(s.points) + rewardCoins;
          a.points += rewardCoins;
          s.experience = count(s.experience) + rewardExp;
          s.attributeBonus = count(s.attributeBonus) + rewardAttrPoints;
          if (boss.kind === 'big') {
            s.expeditionClaimed = { ...(object(s.expeditionClaimed) ? s.expeditionClaimed : {}), [boss.chapter]: now };
            chapterCleared = true;
          }
        }
      } else {
        const coins = count(s.points);
        coinsLost = Math.min(coins, Math.max(OTHERWORLD_RULES.lossPenaltyMin, Math.floor(coins * OTHERWORLD_RULES.lossPenaltyRate)));
        s.points = coins - coinsLost;
        cooldownUntil = now + battle.cooldownMs;
        s.bossCooldown = { ...(object(s.bossCooldown) ? s.bossCooldown : {}), [boss.id]: cooldownUntil };
      }
      s.achievement = a;
      const logRow = { id: 'hunt-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8),
        bossId: boss.id, bossName: boss.name, pointId: boss.pointId, pointName: boss.pointName,
        kind: boss.kind, win, ts: now, coinsLost, firstKill, rewardCoins, rewardExp, rewardAttrPoints };
      s.huntLog = [logRow, ...(Array.isArray(s.huntLog) ? s.huntLog : [])].slice(0, OTHERWORLD_RULES.huntLogLimit);
      return { bossId: boss.id, bossName: boss.name, kind: boss.kind, pointId: boss.pointId,
        win, attempts, coefficient: battle.coefficient, baseStrength: battle.baseStrength,
        bossEffectiveStrength: battle.effectiveStrength, heroStrength: strength.total,
        companionStrength: strength.companionStrength, blindBonus, playerStrength,
        firstKill, rewardCoins, rewardExp, rewardAttrPoints, coinsLost, cooldownUntil, chapterCleared, log: logRow };
    });
  }

  function huntLog(s = store.state) {
    return (Array.isArray(s && s.huntLog) ? s.huntLog : []).map(row => ({ ...row }));
  }

  // 异世界随机事件：触发率 / 好事率 / 奖励只按【运】的属性强度定；60s 冷却，记 luckEventLog。
  const LUCK_EVENT_GOOD = [
    { id: 'chest', name: '林间宝箱', text: '在树根旁摸到一只旧宝箱', coins: 5, exp: 0 },
    { id: 'spring', name: '星落泉', text: '泉水边拾到一枚发亮的银币', coins: 3, exp: 0 },
    { id: 'traveller', name: '旅人馈赠', text: '好心的旅人分了你半块麦饼', coins: 0, exp: 5 },
    { id: 'wisp', name: '流萤引路', text: '一群流萤绕着你转了三圈', coins: 2, exp: 3 },
    { id: 'relic', name: '古碑密语', text: '石碑上浮出一行你看得懂的字', coins: 8, exp: 0 }
  ];
  const LUCK_EVENT_BAD = [
    { id: 'swamp', name: '泥沼失足', text: '一脚踩进泥沼，掉了些硬币', coins: -3, exp: 0 },
    { id: 'fog', name: '迷雾迷路', text: '在迷雾里绕了一圈，丢了点路费', coins: -2, exp: 0 },
    { id: 'crow', name: '顽皮乌鸦', text: '一只乌鸦叼走了你一枚硬币', coins: -1, exp: 0 }
  ];
  function luckEventChance(luck) {
    const L = Math.max(0, Number(luck) || 0);
    return Math.min(OTHERWORLD_RULES.luckEventChanceMax,
      OTHERWORLD_RULES.luckEventChanceBase + OTHERWORLD_RULES.luckEventChancePerLuck * L);
  }
  function maybeOtherworldLuckEvent(options = {}) {
    if (typeof store.transaction !== 'function') return { triggered: false, reason: 'no-store' };
    const rng = options.rng || Math.random;
    const now = options.now == null ? Date.now() : options.now;
    return store.transaction(draft => {
      const s = draft || store.state;
      const last = count(s.luckEventAt);
      if (last && now - last < OTHERWORLD_RULES.luckEventCooldownMs) return { triggered: false, reason: 'cooldown' };
      const luck = attrValues(s).luck;
      const chance = luckEventChance(luck);
      s.luckEventAt = now;   // 不管中没中，60s 内只判一次，避免每秒钟重摇
      if (Number(rng()) >= chance) return { triggered: false, reason: 'miss', luck, chance };
      const goodRate = Math.min(OTHERWORLD_RULES.luckEventGoodRateMax,
        OTHERWORLD_RULES.luckEventGoodRateBase + OTHERWORLD_RULES.luckEventGoodRatePerLuck * luck);
      const good = Number(rng()) < goodRate;
      const pool = good ? LUCK_EVENT_GOOD : LUCK_EVENT_BAD;
      const tpl = pool[Math.floor(Number(rng()) * pool.length) % pool.length] || pool[0];
      const coinsDelta = tpl.coins > 0 ? tpl.coins + luck : tpl.coins;
      const expDelta = tpl.exp + (good ? Math.floor(luck / 2) : 0);
      s.points = Math.max(0, count(s.points) + coinsDelta);
      s.experience = count(s.experience) + Math.max(0, expDelta);
      if (coinsDelta > 0) { const a = achievementFor(s); a.points += coinsDelta; s.achievement = a; }
      const row = { id: tpl.id, name: tpl.name, text: tpl.text, good, coinsDelta, expDelta, ts: now };
      s.luckEventLog = [row, ...(Array.isArray(s.luckEventLog) ? s.luckEventLog : [])].slice(0, OTHERWORLD_RULES.luckEventLogLimit);
      return { triggered: true, ...row, luck, chance, goodRate };
    });
  }
  function luckEventLog(s = store.state) {
    return (Array.isArray(s && s.luckEventLog) ? s.luckEventLog : []).map(row => ({ ...row }));
  }

  // 故事任务：任务 / 好友类 NPC 对话时给 1 条一次性任务，目标是去指定异世界打卡点照片打卡。
  function storyTaskView(row, s) {
    if (!row) return null;
    const target = (Array.isArray(s && s.pointsDB) ? s.pointsDB : []).find(p => p.id === row.targetPointId);
    return { ...row, targetPointName: target ? target.name : '未知地点', done: row.state === 'done' };
  }
  function storyTasks(s = store.state) {
    const src = object(s) ? s : {};
    const map = object(src.storyTasks) ? src.storyTasks : {};
    return Object.keys(map).map(key => storyTaskView(map[key], src)).filter(Boolean);
  }
  function friendsList(s = store.state) {
    const src = object(s) ? s : {};
    const map = object(src.friends) ? src.friends : {};
    return Object.keys(map).map(key => ({ ...map[key], companion: src.companion === key }));
  }
  function talkNpc(pointId, options = {}) {
    if (typeof store.transaction !== 'function') throw new Error('NPC 对话服务尚未就绪，请刷新后重试');
    return store.transaction(draft => {
      const s = draft || store.state;
      const now = options.now == null ? Date.now() : options.now;
      const point = (Array.isArray(s.pointsDB) ? s.pointsDB : []).find(p => p && p.id === pointId && p.world === 'otherworld');
      if (!point) throw new Error('这里没有可对话的 NPC');
      const npc = npcForPoint(pointId, s);
      if (!npc) throw new Error('这里没有可对话的 NPC');
      const location = options.location;
      if (!validLocation(location)) throw new Error('请先获取当前定位后再与 NPC 对话');
      const distance = geoDistanceMeters(location, point);
      if (!Number.isFinite(distance) || distance > point.radius) throw new Error('请进入 NPC 半径范围内再对话');
      const taskMap = { ...(object(s.storyTasks) ? s.storyTasks : {}) };
      const friendMap = { ...(object(s.friends) ? s.friends : {}) };
      const alreadyFriend = !!own(friendMap, npc.id);
      let task = own(taskMap, npc.id) || null;
      let action = 'chat';
      if (!alreadyFriend && npc.type !== 'passerby') {
        if (!task) {
          const targetPointId = storyTargetFor(npc, s);
          task = { npcId: npc.id, npcPointId: npc.pointId, npcName: npc.name, targetPointId,
            state: 'active', givenAt: now, doneAt: 0 };
          taskMap[npc.id] = task;
          s.storyTasks = taskMap;
          action = 'task-given';
        } else if (task.state === 'active') {
          action = 'task-active';
        }
      }
      const friend = own(friendMap, npc.id) || null;
      const target = task && (Array.isArray(s.pointsDB) ? s.pointsDB : []).find(p => p.id === task.targetPointId);
      const setKey = friend ? 'friend' : (task && task.state === 'active' && npc.type !== 'passerby' ? 'task' : 'chat');
      const pool = npc.lines && Array.isArray(npc.lines[setKey]) && npc.lines[setKey].length
        ? npc.lines[setKey] : (npc.lines && npc.lines.chat) || [npc.line || ''];
      const talks = object(s.npcTalks) ? { ...s.npcTalks } : {};
      const turn = count(own(talks, npc.id));
      const placeName = setKey === 'task' ? (target ? target.name : npc.pointName) : npc.pointName;
      const line = String(pool[turn % pool.length] || '').replace(/\{place\}/g, placeName);
      s.npcTalks = { ...talks, [npc.id]: turn + 1 };
      return { npc, action, line, intro: npc.intro, lines: npc.lines, turn,
        friend: friend ? { ...friend, companion: s.companion === npc.id } : null,
        task: task ? storyTaskView(task, s) : null };
    });
  }
  // 同行：最多带 1 位已结识的好友 NPC；传空字符串取消同行。
  function setCompanion(npcId) {
    if (typeof store.transaction !== 'function') throw new Error('同行服务尚未就绪，请刷新后重试');
    return store.transaction(draft => {
      const s = draft || store.state;
      const id = typeof npcId === 'string' ? npcId : '';
      if (!id) { s.companion = ''; return { companion: '', companionStrength: 0, strength: attributeStrength(s) }; }
      const friends = object(s.friends) ? s.friends : {};
      if (!own(friends, id)) throw new Error('完成该 NPC 的故事任务后才能同行');
      s.companion = id;
      return { companion: id, companionStrength: attributeStrength(s).companionStrength, strength: attributeStrength(s) };
    });
  }

  // 图鉴册：按 10 个地点类别把地点纪念章编册；册全集 = 当前地点库该类别 real 地点（现实地点库照旧归现实地图）。
  function codexBooks(s = store.state) {
    const points = Array.isArray(s.pointsDB) ? s.pointsDB : [];
    const souvenirs = object(s.souvenirs) ? s.souvenirs : {};
    const claimed = object(s.codexClaimed) ? s.codexClaimed : {};
    return CODEX_CATS.map(cat => {
      const scope = realPointsFor(points, cat);
      const items = scope.map(p => {
        const sv = own(souvenirs, 'souvenir:' + p.id) ? souvenirs['souvenir:' + p.id] : null;
        const got = hasPhoto(sv);
        return { id: p.id, name: p.name || '未命名地点', collected: got, souvenir: got ? sv : null };
      });
      const collected = items.filter(item => item.collected).length;
      return {
        cat, name: cat + '册', icon: THEME_ICON[cat] || 'pin',
        color: (store.CAT[cat] || store.CAT['打卡']).color,
        total: items.length, collected, complete: items.length > 0 && collected === items.length,
        claimed: !!claimed[cat], emblem: codexEmblem(cat), items
      };
    });
  }

  function pendingCodexCats(s) {
    return codexBooks(s).filter(b => b.complete && !b.claimed).map(b => b.cat);
  }
  // 异世界图鉴：独立于图鉴册的第二套收集。按 10 类别分 10 册，第一版只做「景点」册；
  // 开放册的册全集 = 当前地点库该类别 world === 'otherworld' 的异世界打卡点（随地点库重算）；已得只认照片打卡事实。
  function otherworldCodex(s = store.state) {
    const points = Array.isArray(s.pointsDB) ? s.pointsDB : [];
    const souvenirs = object(s.souvenirs) ? s.souvenirs : {};
    const achievement = achievementFor(s);
    const visited = object(achievement.visited) ? achievement.visited : {};
    return CODEX_CATS.map(cat => {
      const open = OTHERWORLD_OPEN_CATS.includes(cat);
      const scope = open ? otherworldPointsFor(points, cat) : [];
      const items = scope.map(p => {
        const creature = otherworldCreature(p.id);
        const got = photoLit(souvenirs, visited, p.id);
        return { id: p.id, pointId: p.id, pointName: p.name || '未命名地点',
          species: creature.id, name: creature.name, icon: creature.icon, obtained: got };
      });
      const obtained = items.filter(item => item.obtained);
      const missing = items.filter(item => !item.obtained);
      return {
        cat, name: cat + '册', icon: THEME_ICON[cat] || 'pin',
        color: (store.CAT[cat] || store.CAT['打卡']).color,
        open, total: items.length, collected: obtained.length,
        complete: open && items.length > 0 && obtained.length === items.length,
        items, obtained, missing
      };
    });
  }

  // 章节视图：一类别 = 一章 = 一册；节点 = 当前地点库该类别 world === 'otherworld' 的异世界打卡点（册全集口径，随地点库重算）。
  // 节点只认照片打卡事实；全部节点点亮 → 解锁本章大 BOSS NPC → 到地点战斗战胜 → 通关（奖励只发一次）。
  function expeditionChapters(s = store.state, now = Date.now()) {
    const points = Array.isArray(s.pointsDB) ? s.pointsDB : [];
    const souvenirs = object(s.souvenirs) ? s.souvenirs : {};
    const claimed = object(s.expeditionClaimed) ? s.expeditionClaimed : {};
    const achievement = achievementFor(s);
    const allBosses = bossNpcs(s);
    return CODEX_CATS.map(cat => {
      const open = EXPEDITION_OPEN_CATS.includes(cat);
      const nodes = otherworldPointsFor(points, cat).map(p => ({
        id: p.id, name: p.name || '未命名地点',
        lit: photoLit(souvenirs, achievement.visited, p.id)
      }));
      const total = nodes.length, litCount = nodes.filter(n => n.lit).length, remaining = total - litCount;
      const unlocked = open && total > 0 && litCount === total;
      const bigRaw = open ? allBosses.find(b => b.chapter === cat && b.kind === 'big') || null : null;
      const bigBoss = bigRaw ? bossStatusFor(bigRaw, s, now) : null;
      const defeated = !!(bigBoss && bigBoss.defeated);
      const cleared = !!own(claimed, cat) || defeated;
      return {
        cat, name: cat + '章', icon: THEME_ICON[cat] || 'pin',
        color: (store.CAT[cat] || store.CAT['打卡']).color,
        open, total, litCount, remaining, unlocked,
        complete: cleared, cleared, claimed: cleared,
        reward: EXPEDITION_REWARD, exp: EXPEDITION_EXP,
        boss: bigBoss, bigBoss, nodes
      };
    });
  }

  const DAILY_TASKS = [
    { id: 't1', title: '完成 1 次照片打卡', reward: 10 },
    { id: 't2', title: '完成 1 个「没去过」的新地点照片打卡', reward: 20 },
    { id: 't3', title: '完成 2 次不同地点的照片打卡', reward: 10 }
  ];
  const DAILY_ALL_BONUS = 20;

  function dayKey(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // 每日任务：3 条固定任务，每天本地时间 0:00 重置；进度只认照片打卡（演示照常、到访不计）。
  function dailyTasks(s = store.state, now = Date.now()) {
    const today = dayKey(now);
    const d = object(s.daily) && s.daily.date === today ? s.daily : null;
    const awarded = d && object(d.awarded) ? d.awarded : {};
    const rows = (Array.isArray(s.checkins) ? s.checkins : []).filter(c => c && c.photoVerified === true && isToday(c.ts, now));
    const distinct = new Set(rows.map(c => c.pointId)).size;
    const done = [rows.length >= 1, rows.some(c => c.first === true), distinct >= 2];
    const tasks = DAILY_TASKS.map((t, i) => ({ id: t.id, title: t.title, reward: t.reward, done: done[i], claimed: !!awarded[t.id] }));
    const allDone = done.every(Boolean);
    const st = achievementFor(s).streak || { count: 0, last: 0 };
    const alive = !!st.last && (isToday(st.last, now) || isYesterday(st.last, now));
    return { date: today, tasks, allDone, allClaimed: !!awarded.all, allBonus: DAILY_ALL_BONUS,
      streak: { count: alive ? count(st.count) : 0, signedToday: done.some(Boolean) } };
  }

  // 每日任务结算：把当日新达成的任务与三条全清奖励一次性入账。
  function settleDaily(s, a, now, view) {
    const dailyView = view || dailyTasks(s, now);
    if (!object(s.daily) || s.daily.date !== dailyView.date) s.daily = { date: dailyView.date, awarded: {} };
    if (!object(s.daily.awarded)) s.daily.awarded = {};
    let dailyReward = 0;
    const newDaily = [];
    dailyView.tasks.forEach(t => {
      if (t.done && !s.daily.awarded[t.id]) { s.daily.awarded[t.id] = true; dailyReward += t.reward; newDaily.push(t.id); }
    });
    let dailyExp = 0;
    if (dailyView.allDone && !s.daily.awarded.all) {
      s.daily.awarded.all = true; dailyReward += dailyView.allBonus; newDaily.push('all');
      dailyExp += DAILY_ALL_EXP; s.experience = count(s.experience) + DAILY_ALL_EXP;
    }
    if (dailyReward) { s.points = count(s.points) + dailyReward; a.points += dailyReward; s.achievement = a; }
    return { dailyReward, newDaily, dailyExp };
  }

  // 已收集地点纪念章数（统计用；不再决定等级）。
  function collectedCount(s = store.state) {
    return Object.keys(object(s.souvenirs) ? s.souvenirs : {}).length;
  }

  // 冒险者等级：参数为经验值；返回当前级、下一级与离下一级的经验差额。
  function adventurerLevelFor(experience) {
    const exp = count(experience);
    let cur = ADVENTURER_LEVELS[0];
    for (const l of ADVENTURER_LEVELS) if (exp >= l.min) cur = l;
    const next = ADVENTURER_LEVELS[ADVENTURER_LEVELS.indexOf(cur) + 1] || null;
    return { exp, cur, next, remaining: next ? next.min - exp : 0 };
  }

  // 属性点：每升 1 级累计 1 点（冒险者等级 - 1）+ 故事任务 / BOSS 首杀奖励属性点；自由加到 攻 / 防 / 运，决定属性强度。
  const ATTRIBUTE_NAMES = { atk: '攻', def: '防', luck: '运' };
  const ATTRIBUTES = store.ATTRIBUTE_KEYS.map(key => ({ key, name: ATTRIBUTE_NAMES[key] || key }));

  function attrValues(s) {
    const src = object(s && s.attributes) ? s.attributes : {};
    return Object.fromEntries(ATTRIBUTES.map(a => [a.key, count(src[a.key])]));
  }

  function attributeStatus(s = store.state) {
    const lv = adventurerLevelFor(s && s.experience);
    const attrs = attrValues(s);
    const bonus = Math.max(0, Math.floor(Number(s && s.attributeBonus) || 0));
    const earned = Math.max(0, lv.cur.lv - 1) + bonus;
    const spent = ATTRIBUTES.reduce((sum, a) => sum + attrs[a.key], 0);
    return { earned, bonus, spent, free: Math.max(0, earned - spent), attrs,
      strength: attributeStrength(s),
      items: ATTRIBUTES.map(a => ({ key: a.key, name: a.name, value: attrs[a.key] })) };
  }

  function allocateAttribute(key, amount = 1) {
    if (!ATTRIBUTES.some(a => a.key === key)) throw new Error('属性类型无效');
    if (!Number.isInteger(amount) || amount < 1) throw new Error('属性点分配数量无效');
    if (typeof store.transaction !== 'function') throw new Error('属性点服务尚未就绪，请刷新后重试');
    return store.transaction(draft => {
      const s = draft || store.state;
      const status = attributeStatus(s);
      if (amount > status.free) throw new Error('可用属性点不足');
      const attrs = attrValues(s);
      attrs[key] += amount;
      s.attributes = attrs;
      return attributeStatus(s);
    });
  }

  function adventurerLevel(s = store.state) {
    return { ...adventurerLevelFor(s && s.experience), attributePoints: attributeStatus(s) };
  }

  function sameDay(a, b) {
    const x = new Date(a), y = new Date(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  }
  function isToday(ts, now = Date.now()) {
    return !!ts && sameDay(ts, now);
  }
  function isYesterday(ts, now = Date.now()) {
    if (!ts) return false;
    const previous = new Date(now);
    previous.setDate(previous.getDate() - 1);
    return sameDay(ts, previous);
  }
  function nextStreak(streak, now) {
    const last = count(streak && streak.last), n = count(streak && streak.count);
    if (isToday(last, now)) return { count: n || 1, last };
    return { count: isYesterday(last, now) ? n + 1 : 1, last: now };
  }

  function usedPhotosFor(s, a) {
    const rows = [...(Array.isArray(s.checkins) ? s.checkins : []), ...Object.values(s.visited || {}),
      ...Object.values(a.visited || {}), ...Object.values(s.souvenirs || {}), ...Object.values(s.legacySouvenirs || {})];
    return { ...(object(a.usedPhotos) ? a.usedPhotos : {}),
      ...Object.fromEntries(rows.filter(hasPhoto).map(row => [row.photoId, true])) };
  }

  // 缺少 v5 成就时，只恢复有照片的历史，不把旧金币/无照片到访升级为照片成就。
  function achievementFor(s) {
    if (object(s.achievement)) {
      const a = s.achievement;
      return { ...a, visited: object(a.visited) ? a.visited : {}, total: count(a.total),
        points: count(a.points), streak: { count: count(a.streak && a.streak.count), last: count(a.streak && a.streak.last) },
        usedPhotos: object(a.usedPhotos) ? a.usedPhotos : {} };
    }
    const a = { visited: {}, total: 0, points: 0, streak: { count: 0, last: 0 }, usedPhotos: {} };
    const rows = (Array.isArray(s.checkins) ? s.checkins : []).filter(hasPhoto);
    // visited 可能还保留已经超出历史条数上限的最近一张照片。
    for (const [pointId, v] of Object.entries(s.visited || {})) {
      if (hasPhoto(v) && !rows.some(row => row.photoId === v.photoId)) {
        rows.push({ ...v, pointId, ts: v.lastTs, reward: 0 });
      }
    }
    rows.sort((a, b) => count(a.ts) - count(b.ts));
    for (const row of rows) {
      if (!row.pointId || own(a.usedPhotos, row.photoId)) continue;
      const ts = count(row.ts), prev = own(a.visited, row.pointId);
      a.visited = { ...a.visited, [row.pointId]: { count: (prev ? prev.count : 0) + 1,
        firstTs: prev ? prev.firstTs : ts, lastTs: ts, photoId: row.photoId, photoVerified: true } };
      a.usedPhotos = { ...a.usedPhotos, [row.photoId]: true };
      a.total += 1;
      a.points += count(row.reward);
      if (ts && row.photoVerified === true) a.streak = nextStreak(a.streak, ts);
    }
    return a;
  }

  // 成就优先；旧的有照片记录仍用于冷却，无照片记录不会阻止首次补照片。
  function photoVisit(s, pointId, a) {
    const current = own(a.visited, pointId);
    let visit = current ? { ...current } : null;
    const add = row => {
      if (!hasPhoto(row)) return;
      const ts = count(row.lastTs == null ? row.ts : row.lastTs);
      if (!visit) visit = { count: 1, firstTs: ts, lastTs: ts, photoId: row.photoId, photoVerified: true };
      else visit.lastTs = Math.max(count(visit.lastTs), ts);
    };
    add(own(s.visited, pointId));
    for (const row of Array.isArray(s.checkins) ? s.checkins : []) {
      if (row && row.pointId === pointId) add(row);
    }
    return visit;
  }

  function repeatEligible(p) {
    const s = store.state, visit = photoVisit(s, p.id, achievementFor(s));
    return !!visit && Date.now() - count(visit.lastTs) >= COOLDOWN;
  }

  function photoUsed(s, a, photoId) {
    if (own(a.usedPhotos, photoId)) return true;
    return [s.checkins || [], Object.values(s.visited || {}), Object.values(a.visited),
      Object.values(s.souvenirs || {})].some(rows => rows.some(row => row && row.photoId === photoId));
  }

  function validLocation(location) {
    return object(location) && Number.isFinite(location.lat) && Number.isFinite(location.lng) &&
      location.lat >= -90 && location.lat <= 90 && location.lng >= -180 && location.lng <= 180;
  }

  // 同步校验并原子提交；保存失败时由 Store.transaction 恢复状态，照片授权仍可重试。
  function doCheckin(point, evidence) {
    if (typeof store.transaction !== 'function' || typeof store.isPhotoReady !== 'function' ||
        typeof store.consumePhoto !== 'function') throw new Error('照片打卡服务尚未就绪，请刷新后重试');
    const result = store.transaction(draft => {
      const s = draft || store.state;
      const p = point && Array.isArray(s.pointsDB) && s.pointsDB.find(item => item.id === point.id);
      if (!p || !validLocation(p) || !Number.isFinite(p.radius) || p.radius < 0) {
        throw new Error('打卡地点不在当前地点库中');
      }
      if (!object(evidence) || typeof evidence.photoId !== 'string' || !evidence.photoId.trim()) {
        throw new Error('请先上传一张打卡地照片');
      }
      if ((evidence.caption != null && typeof evidence.caption !== 'string') ||
          (evidence.shared != null && typeof evidence.shared !== 'boolean') ||
          (evidence.simulated != null && typeof evidence.simulated !== 'boolean')) {
        throw new Error('照片打卡信息格式不正确');
      }
      const photoId = evidence.photoId;
      if (store.isPhotoReady(photoId) !== true) throw new Error('照片尚未保存、未经授权或已经用于打卡，请重新上传');
      if (!validLocation(evidence.location)) throw new Error('请先获取有效定位再上传照片打卡');
      const distance = global.Geo.distanceMeters(evidence.location, p);
      if (!Number.isFinite(distance) || distance > p.radius) throw new Error('请进入打卡地点围栏范围内再提交照片');
      const a = achievementFor(s);
      a.usedPhotos = usedPhotosFor(s, a);
      if (photoUsed(s, a, photoId)) throw new Error('这张照片已经用于打卡，请上传一张新照片');
      const now = Date.now(), previous = photoVisit(s, p.id, a);
      if (previous && now - count(previous.lastTs) < COOLDOWN) {
        throw new Error('该地点照片打卡尚未满 24 小时，请稍后再来');
      }
      const first = !previous, prize = prizeFor(p);
      const reward = first ? count(p.reward) + 5 : Math.max(3, Math.round(count(p.reward) / 2));
      const checkins = Array.isArray(s.checkins) ? s.checkins : [];
      let id = 'checkin-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      while (checkins.some(row => row && row.id === id)) id += '-1';
      const checkin = { id, pointId: p.id, name: p.name, cat: p.cat, ts: now,
        lat: evidence.location.lat, lng: evidence.location.lng, reward, first,
        photoId, photoVerified: true, caption: (evidence.caption || '').slice(0, 280),
        shared: evidence.shared === true, simulated: evidence.simulated === true };

      a.total += 1;
      a.points += reward;
      a.visited = { ...a.visited, [p.id]: { count: count(previous && previous.count) + 1,
        firstTs: previous ? count(previous.firstTs) || now : now, lastTs: now, photoId, photoVerified: true } };
      // 即使历史被截断，也永久阻止同一个照片 ID 再次领取奖励。
      a.usedPhotos = { ...a.usedPhotos, [photoId]: true };
      s.achievement = a;
      s.points = count(s.points) + reward;
      s.totalCheckins = count(s.totalCheckins) + 1;
      const oldVisit = own(s.visited, p.id);
      s.visited = { ...(s.visited || {}), [p.id]: { ...(oldVisit || {}), count: count(oldVisit && oldVisit.count) + 1,
        firstTs: oldVisit ? count(oldVisit.firstTs) || now : now, lastTs: now,
        photoId, photoVerified: true } };

      s.souvenirs = object(s.souvenirs) ? s.souvenirs : {};
      let newSouvenir = null;
      const collected = own(s.souvenirs, prize.id);
      if (!collected || !hasPhoto(collected)) {
        newSouvenir = { id: prize.id, pointId: p.id, name: prize.name, icon: prize.icon,
          color: prize.color, code: prize.code, collectedAt: now, photoId, photoVerified: true };
        s.souvenirs = { ...s.souvenirs, [prize.id]: newSouvenir };
      }
      const newCodexCats = pendingCodexCats(s);
      let codexReward = 0;
      if (newCodexCats.length) {
        const nextClaimed = object(s.codexClaimed) ? { ...s.codexClaimed } : {};
        newCodexCats.forEach(cat => { nextClaimed[cat] = now; });
        s.codexClaimed = nextClaimed;
        codexReward = newCodexCats.length * CODEX_REWARD;
        s.points = count(s.points) + codexReward;
        a.points += codexReward;
        s.achievement = a;
      }
      // 异界远征：本次照片打卡只点亮节点；全节点点亮解锁大 BOSS NPC，不再自动通关发奖。
      // 通关奖励在讨伐大 BOSS 首杀时由 settleBattle 发放（只发一次）。
      const newExpeditionChapters = [], expeditionReward = 0, expeditionExp = 0;
      // 故事任务：本次照片打卡命中任务目标地点 → 领奖并让该 NPC 成为好友。
      let storyReward = 0, storyExp = 0, storyAttrPoints = 0;
      const storyDone = [], newFriends = [];
      const taskMap = object(s.storyTasks) ? { ...s.storyTasks } : {};
      Object.keys(taskMap).forEach(npcId => {
        const task = taskMap[npcId];
        if (!task || task.state !== 'active' || task.targetPointId !== p.id) return;
        const npc = npcForPoint(task.npcPointId, s);
        taskMap[npcId] = { ...task, state: 'done', doneAt: now };
        storyReward += OTHERWORLD_RULES.storyReward.coins;
        storyExp += OTHERWORLD_RULES.storyReward.exp;
        storyAttrPoints += OTHERWORLD_RULES.storyReward.attrPoints;
        const npcName = npc ? npc.name : (task.npcName || 'NPC');
        s.friends = { ...(object(s.friends) ? s.friends : {}), [npcId]: {
          id: npcId, name: npcName, pointId: (npc && npc.pointId) || task.npcPointId || '',
          becameAt: now, strength: OTHERWORLD_RULES.partnerStrength } };
        storyDone.push({ npcId, npcName, targetPointId: p.id });
        newFriends.push(npcId);
      });
      if (storyDone.length) {
        s.storyTasks = taskMap;
        s.points = count(s.points) + storyReward;
        a.points += storyReward;
        s.experience = count(s.experience) + storyExp;
        s.attributeBonus = count(s.attributeBonus) + storyAttrPoints;
      }
      s.checkins = [checkin, ...checkins].slice(0, 200);
      const dailyView = dailyTasks(s, now);
      if (dailyView.tasks.some(t => t.done)) {
        a.streak = nextStreak(a.streak, now);
        s.streak = { ...a.streak };
      }
      const firstExp = first ? FIRST_PHOTO_EXP : 0;
      if (firstExp) s.experience = count(s.experience) + firstExp;
      const { dailyReward, dailyExp, newDaily } = settleDaily(s, a, now, dailyView);
      const expReward = firstExp + dailyExp + storyExp;
      s.achievement = a;
      // 异世界图鉴：首次照片打卡得一只异世界生物（同地点固定同种，按地点 id 派生）。
      const newCreature = first ? { ...otherworldCreature(p.id), pointId: p.id, pointName: p.name } : null;
      return { reward, first, streak: a.streak.count, souvenir: newSouvenir, prize, checkin,
        newCodexCats, codexReward, newDaily, dailyReward,
        newExpeditionChapters, expeditionReward, expeditionExp, expReward,
        storyDone, storyReward, storyExp, storyAttrPoints, newFriends,
        otherworldCreature: newCreature };
    });
    store.consumePhoto(result.checkin.photoId);
    return result;
  }

  function pointStatus(p, cur) {
    const s = store.state, a = achievementFor(s);
    const v = own(s.visited, p.id), verified = photoVisit(s, p.id, a);
    const d = cur ? global.Geo.distanceMeters(cur, p) : null;
    const inRange = d != null && Number.isFinite(d) && d <= p.radius;
    const repeatOk = !verified || Date.now() - count(verified.lastTs) >= COOLDOWN;
    const collected = hasPhoto(own(s.souvenirs, 'souvenir:' + p.id));
    const visit = own(a.visited, p.id) || v || verified;
    return { visited: !!v || !!verified, photoVerified: !!verified, collected,
      count: visit ? count(visit.count) : 0, dist: d, inRange, repeatOk };
  }

  global.Rewards = { ADVENTURER_LEVELS, ATTRIBUTES, THEME_ICON, adventurerLevelFor, adventurerLevel,
    OTHERWORLD_CAT_NAMES, OTHERWORLD_CAT_ICONS, otherworldCatName, otherworldPinIcon,
    generateOtherworldPoints, ensureOtherworldPoints, otherworldPoints: (s = store.state) => otherworldPointsOf(s).map(p => ({ ...p })),
    attributeStatus, attributeStrength, allocateAttribute, SHOP_ITEMS, SHOP_KINDS, shopStatus, buyShopItem, equipShopItem, legacyPoints,
    FIRST_PHOTO_EXP, DAILY_ALL_EXP, collectedCount, doCheckin, pointStatus,
    isToday, repeatEligible, prizeFor, souvenirCode, codexBooks, CODEX_CATS, CODEX_REWARD,
    otherworldCreature, otherworldCodex, OTHERWORLD_OPEN_CATS,
    expeditionChapters, EXPEDITION_OPEN_CATS, EXPEDITION_REWARD, EXPEDITION_EXP,
    dailyTasks, DAILY_TASKS, DAILY_ALL_BONUS,
    OTHERWORLD_RULES, npcs, npcForPoint, bossNpcs, bossById, bossForPoint, bosses, bossStatus, bossBattleNumbers,
    blindHint, battleStatus, startBattle, cancelBattle, settleBattle, huntLog,
    maybeOtherworldLuckEvent, luckEventLog, luckEventChance,
    storyTasks, friendsList, talkNpc, setCompanion, NPC_TYPE_NAMES };
})(window);
