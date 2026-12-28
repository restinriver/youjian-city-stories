/* ========== pixel-icons.js · 全站统一像素图标映射与渲染 helper ==========
 * 所有用户可见图标统一从本表取（16×16 透明底 PNG，CC0 · pixel-search-zh 选图 + Pixel-Art-Lighter 调光）。
 * 用法：PixelIcons.img('coin', { size: 16, alt: '金币' }) / PixelIcons.url(key)
 * 约定：图标值（如 Store.CAT[cat].icon）存 key；旧数据里的 emoji 通过 LEGACY 映射兜底。
 * ========================================================================== */
(function (global) {
  'use strict';

  var UI = 'assets/pixel/ui/';

  // key -> [相对路径, 可读中文名]
  var TABLE = {
    // 地点分类（10）
    'category-scenic': [UI + 'category-scenic.png', '景点'],
    'category-food': [UI + 'category-food.png', '美食'],
    'category-sport': [UI + 'category-sport.png', '运动'],
    'category-study': [UI + 'category-study.png', '学习'],
    'category-shopping': [UI + 'category-shopping.png', '购物'],
    'category-coffee': [UI + 'category-coffee.png', '咖啡'],
    'category-culture': [UI + 'category-culture.png', '文化'],
    'category-fun': [UI + 'category-fun.png', '娱乐'],
    'category-transit': [UI + 'category-transit.png', '交通'],
    'category-nature': [UI + 'category-nature.png', '自然'],
    // 导航 / 界面 / 状态 / 奖励（25）
    'pin': [UI + 'pin.png', '定位图钉'],
    'pushpin': [UI + 'pushpin.png', '图钉'],
    'compass': [UI + 'compass.png', '指南针'],
    'map': [UI + 'map.png', '地图'],
    'trophy': [UI + 'trophy.png', '奖杯'],
    'user': [UI + 'user.png', '探索者'],
    'medal': [UI + 'medal.png', '纪念章'],
    'flag': [UI + 'flag.png', '旗帜'],
    'gear': [UI + 'gear.png', '设置'],
    'target': [UI + 'target.png', '定位'],
    'lock': [UI + 'lock.png', '锁屏'],
    'arrow-right': [UI + 'arrow-right.png', '前往'],
    'camera': [UI + 'camera.png', '照片'],
    'cloud': [UI + 'cloud.png', '云服务器'],
    'coin': [UI + 'coin.png', '金币'],
    'gift': [UI + 'gift.png', '首访礼物'],
    'party': [UI + 'party.png', '庆祝'],
    'repeat': [UI + 'repeat.png', '再次打卡'],
    'paw': [UI + 'paw.png', '异世界生物'],
    'swords': [UI + 'swords.png', '异界远征'],
    'check': [UI + 'check.png', '完成'],
    'heart': [UI + 'heart.png', '想去'],
    'calendar': [UI + 'calendar.png', '每日任务'],
    'fire': [UI + 'fire.png', '连签'],
    'cart': [UI + 'cart.png', '商店'],
    // 异世界生物 / 头像（15）
    'slime': [UI + 'slime.png', '雾光史莱姆'],
    'fairy': [UI + 'fairy.png', '星火妖精'],
    'rock': [UI + 'rock.png', '苔岩地精'],
    'butterfly': [UI + 'butterfly.png', '夜光妖蛾'],
    'eagle': [UI + 'eagle.png', '铁羽狮鹫'],
    'fox': [UI + 'fox.png', '炽焰灵狐'],
    'snowflake': [UI + 'snowflake.png', '霜语幽光'],
    'lightning': [UI + 'lightning.png', '雷纹角兽'],
    'cat': [UI + 'cat.png', '月影猫妖'],
    'beetle': [UI + 'beetle.png', '晶甲圣甲虫'],
    'bird': [UI + 'bird.png', '风铃青鸟'],
    'sunflower': [UI + 'sunflower.png', '向日葵'],
    'robot': [UI + 'robot.png', '机器人'],
    'leaf': [UI + 'leaf.png', '绿叶'],
    'astronaut': [UI + 'astronaut.png', '宇航员'],
    // 复用已有像素素材（票 01 及更早）
    'castle': ['assets/pixel/castle-tower.png', '城堡塔'],
    'wizard': ['assets/pixel/wizard-hat.png', '巫师帽'],
    'dragon': ['assets/pixel/dragon.png', '龙'],
    'sparkle': ['assets/pixel/stardust.png', '星尘'],
    'moon': ['assets/pixel/crescent-moon.png', '月牙'],
    // 异世界专版（31）：10 类图钉 / 3 型 NPC 头像 / 大 & 小 BOSS / 8 种地图装饰 / 酒馆页签 / 7 种地标（CC0 · pixel-search-zh）
    'ow-pin-scenic': ['assets/pixel/otherworld/ow-pin-scenic.png', '奇境图钉'],
    'ow-pin-food': ['assets/pixel/otherworld/ow-pin-food.png', '炉火图钉'],
    'ow-pin-sport': ['assets/pixel/otherworld/ow-pin-sport.png', '试炼图钉'],
    'ow-pin-study': ['assets/pixel/otherworld/ow-pin-study.png', '秘典图钉'],
    'ow-pin-shopping': ['assets/pixel/otherworld/ow-pin-shopping.png', '集市图钉'],
    'ow-pin-coffee': ['assets/pixel/otherworld/ow-pin-coffee.png', '茶馆图钉'],
    'ow-pin-culture': ['assets/pixel/otherworld/ow-pin-culture.png', '遗迹图钉'],
    'ow-pin-fun': ['assets/pixel/otherworld/ow-pin-fun.png', '游宴图钉'],
    'ow-pin-transit': ['assets/pixel/otherworld/ow-pin-transit.png', '驿道图钉'],
    'ow-pin-nature': ['assets/pixel/otherworld/ow-pin-nature.png', '灵林图钉'],
    'ow-npc-passerby': ['assets/pixel/otherworld/ow-npc-passerby.png', '异世界路人头像'],
    'ow-npc-task': ['assets/pixel/otherworld/ow-npc-task.png', '异世界任务 NPC 头像'],
    'ow-npc-friend': ['assets/pixel/otherworld/ow-npc-friend.png', '异世界好友 NPC 头像'],
    'ow-boss-big': ['assets/pixel/otherworld/ow-boss-big.png', '异世界大 BOSS'],
    'ow-boss-small': ['assets/pixel/otherworld/ow-boss-small.png', '异世界小 BOSS'],
    'ow-deco-castle': ['assets/pixel/otherworld/ow-deco-castle.png', '异世界城堡装饰'],
    'ow-deco-tower': ['assets/pixel/otherworld/ow-deco-tower.png', '异世界塔楼装饰'],
    'ow-deco-forest': ['assets/pixel/otherworld/ow-deco-forest.png', '异世界森林装饰'],
    'ow-deco-moon': ['assets/pixel/otherworld/ow-deco-moon.png', '异世界月亮装饰'],
    'ow-deco-compass': ['assets/pixel/otherworld/ow-deco-compass.png', '异世界罗盘装饰'],
    'ow-deco-tavern': ['assets/pixel/otherworld/ow-deco-tavern.png', '异世界酒馆装饰'],
    'ow-deco-signpost': ['assets/pixel/otherworld/ow-deco-signpost.png', '异世界路牌装饰'],
    'ow-deco-windmill': ['assets/pixel/otherworld/ow-deco-windmill.png', '异世界风车装饰'],
    'ow-tab-tavern': ['assets/pixel/otherworld/ow-tab-tavern.png', '酒馆页签'],
    'ow-landmark-capital': ['assets/pixel/otherworld/ow-landmark-capital.png', '异世界王城地标'],
    'ow-landmark-town': ['assets/pixel/otherworld/ow-landmark-town.png', '异世界集镇地标'],
    'ow-landmark-temple': ['assets/pixel/otherworld/ow-landmark-temple.png', '异世界神殿地标'],
    'ow-landmark-ruin': ['assets/pixel/otherworld/ow-landmark-ruin.png', '异世界遗迹地标'],
    'ow-landmark-forest': ['assets/pixel/otherworld/ow-landmark-forest.png', '异世界山林地标'],
    'ow-landmark-lake': ['assets/pixel/otherworld/ow-landmark-lake.png', '异世界湖泊地标'],
    'ow-landmark-camp': ['assets/pixel/otherworld/ow-landmark-camp.png', '异世界营地地标']
  };

  var ICONS = {};
  Object.keys(TABLE).forEach(function (key) {
    ICONS[key] = { src: TABLE[key][0], label: TABLE[key][1] };
  });

  // 旧版数据（localStorage 里的纪念章 icon 等）用 emoji 字符存储；这里用码点转义兜底，源码不留 emoji。
  var LEGACY = {};
  LEGACY['\u{1F3DE}\u{FE0F}'] = 'category-scenic';
  LEGACY['\u{1F35C}'] = 'category-food';
  LEGACY['\u{26BD}'] = 'category-sport';
  LEGACY['\u{1F4DA}'] = 'category-study';
  LEGACY['\u{1F6CD}\u{FE0F}'] = 'category-shopping';
  LEGACY['\u{2615}'] = 'category-coffee';
  LEGACY['\u{1F3DB}\u{FE0F}'] = 'category-culture';
  LEGACY['\u{1F3A1}'] = 'category-fun';
  LEGACY['\u{1F687}'] = 'category-transit';
  LEGACY['\u{1F333}'] = 'category-nature';
  LEGACY['\u{1F4CD}'] = 'pin';
  LEGACY['\u{1F4CC}'] = 'pushpin';
  LEGACY['\u{1F9ED}'] = 'compass';
  LEGACY['\u{1F5FA}\u{FE0F}'] = 'map';
  LEGACY['\u{1F3C6}'] = 'trophy';
  LEGACY['\u{1F464}'] = 'user';
  LEGACY['\u{1F3C5}'] = 'medal';
  LEGACY['\u{1F3C5}\u{FE0F}'] = 'medal';
  LEGACY['\u{1F396}\u{FE0F}'] = 'medal';
  LEGACY['\u{1F6A9}'] = 'flag';
  LEGACY['\u{2699}\u{FE0F}'] = 'gear';
  LEGACY['\u{1F3AF}'] = 'target';
  LEGACY['\u{1F512}'] = 'lock';
  LEGACY['\u{2197}\u{FE0F}'] = 'arrow-right';
  LEGACY['\u{1F4F7}'] = 'camera';
  LEGACY['\u{1F4F8}'] = 'camera';
  LEGACY['\u{2601}\u{FE0F}'] = 'cloud';
  LEGACY['\u{1FA99}'] = 'coin';
  LEGACY['\u{1F381}'] = 'gift';
  LEGACY['\u{1F389}'] = 'party';
  LEGACY['\u{1F501}'] = 'repeat';
  LEGACY['\u{1F43E}'] = 'paw';
  LEGACY['\u{2694}\u{FE0F}'] = 'swords';
  LEGACY['\u{2705}'] = 'check';
  LEGACY['\u{2665}'] = 'heart';
  LEGACY['\u{1F5D3}\u{FE0F}'] = 'calendar';
  LEGACY['\u{1F525}'] = 'fire';
  LEGACY['\u{1F6D2}'] = 'cart';
  LEGACY['\u{2728}'] = 'sparkle';
  LEGACY['\u{1FAC7}'] = 'slime';
  LEGACY['\u{1F9DA}'] = 'fairy';
  LEGACY['\u{1FAA8}'] = 'rock';
  LEGACY['\u{1F98B}'] = 'butterfly';
  LEGACY['\u{1F985}'] = 'eagle';
  LEGACY['\u{1F98A}'] = 'fox';
  LEGACY['\u{2744}\u{FE0F}'] = 'snowflake';
  LEGACY['\u{26A1}'] = 'lightning';
  LEGACY['\u{1F408}'] = 'cat';
  LEGACY['\u{1F431}'] = 'cat';
  LEGACY['\u{1FAB2}'] = 'beetle';
  LEGACY['\u{1F426}'] = 'bird';
  LEGACY['\u{1F9D9}'] = 'wizard';
  LEGACY['\u{1F409}'] = 'dragon';
  LEGACY['\u{1F33B}'] = 'sunflower';
  LEGACY['\u{1F916}'] = 'robot';
  LEGACY['\u{1F33F}'] = 'leaf';
  LEGACY['\u{1F9D1}\u{200D}\u{1F680}'] = 'astronaut';

  var SAFE_PATH = /^assets\/[A-Za-z0-9_./-]+\.(?:png|svg)$/;

  function text(value) { return value == null ? '' : String(value); }

  function escapeAttr(value) {
    return text(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  // 接受 key、素材相对路径、旧 emoji；始终返回映射表内的 key，解析不到时回退 pin。
  function keyOf(value) {
    var raw = text(value).trim();
    if (!raw) return 'pin';
    if (Object.prototype.hasOwnProperty.call(ICONS, raw)) return raw;
    if (Object.prototype.hasOwnProperty.call(LEGACY, raw)) return LEGACY[raw];
    if (SAFE_PATH.test(raw)) {
      var keys = Object.keys(ICONS);
      for (var i = 0; i < keys.length; i++) if (ICONS[keys[i]].src === raw) return keys[i];
    }
    return 'pin';
  }

  function infoOf(value) {
    var raw = text(value).trim();
    var key = keyOf(value);
    // 未知但合法的素材相对路径直接透传，不被 keyOf 的回退吞掉。
    if (SAFE_PATH.test(raw) && ICONS[key].src !== raw) return { src: raw, label: '图标' };
    return ICONS[key];
  }

  function url(value) { return infoOf(value).src; }

  function label(value) { return infoOf(value).label; }

  // opts: { size: 18, alt: 自定义（默认用可读中文名；传 '' 表示纯装饰并加 aria-hidden）, cls: 附加类名 }
  function img(value, opts) {
    opts = opts || {};
    var info = infoOf(value);
    var size = Number(opts.size) > 0 ? Number(opts.size) : 18;
    var alt = opts.alt === undefined ? info.label : text(opts.alt);
    var cls = 'px-icon' + (opts.cls ? ' ' + text(opts.cls) : '');
    var hidden = alt ? '' : ' aria-hidden="true"';
    return '<img class="' + escapeAttr(cls) + '" src="' + escapeAttr(info.src) + '" alt="' + escapeAttr(alt) +
      '" width="' + size + '" height="' + size + '"' + hidden + ' decoding="async" draggable="false">';
  }

  global.PixelIcons = {
    ICONS: ICONS,
    keys: Object.keys(ICONS),
    keyOf: keyOf,
    url: url,
    label: label,
    img: img
  };
})(typeof window !== 'undefined' ? window : globalThis);
