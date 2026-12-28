/* 统一占位素材：替换本文件映射即可换图，无需改页面模板。 */
(function (global) {
  'use strict';

  const categories = {
    '景点': 'category-scenic',
    '美食': 'category-food',
    '运动': 'category-sport',
    '学习': 'category-study',
    '购物': 'category-shopping',
    '咖啡': 'category-coffee',
    '文化': 'category-culture',
    '娱乐': 'category-fun',
    '交通': 'category-transit',
    '自然': 'category-nature',
    '打卡': 'category-checkin'
  };

  // 固定素材 ID → 相对素材 URL（16×16 像素画 PNG，pixel-search-zh 选图 + Pixel-Art-Lighter 调光）。
  const assets = {
    'category-scenic': 'assets/pixel/art/category-scenic.png',
    'category-food': 'assets/pixel/art/category-food.png',
    'category-sport': 'assets/pixel/art/category-sport.png',
    'category-study': 'assets/pixel/art/category-study.png',
    'category-shopping': 'assets/pixel/art/category-shopping.png',
    'category-coffee': 'assets/pixel/art/category-coffee.png',
    'category-culture': 'assets/pixel/art/category-culture.png',
    'category-fun': 'assets/pixel/art/category-fun.png',
    'category-transit': 'assets/pixel/art/category-transit.png',
    'category-nature': 'assets/pixel/art/category-nature.png',
    'category-checkin': 'assets/pixel/art/category-checkin.png',
    'brand-pin': 'assets/pixel/art/brand-pin.png',
    'empty-map': 'assets/pixel/art/empty-map.png',
    'empty-collection': 'assets/pixel/art/empty-collection.png',
    'coin': 'assets/pixel/art/coin.png',
    'runner': 'assets/pixel/art/runner.png',
    'medal': 'assets/pixel/art/medal.png'
  };

  // 单地点覆盖：{ 'place:<point.id>': 'assets/places/example.png',
  //                'souvenir:<point.id>': 'assets/souvenirs/example.png' }
  // 仅接受相对图片 URL；无效映射自动回退。不要把用户输入当成素材 URL。
  const overrides = {};
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const text = value => value == null ? '' : String(value);
  const escape = value => text(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  function classes(value) {
    return text(value).split(/\s+/).filter(token => /^[a-zA-Z_][\w-]*$/.test(token)).join(' ');
  }

  function relativeImage(value) {
    const url = text(value).trim();
    // 禁止协议、根路径、转义反斜线、HTML/控制字符、查询与片段。
    if (!url || /^(?:[a-z][a-z\d+.-]*:|[\\/]|[?#])/i.test(url) ||
        /[\u0000-\u0020\u007f<>"'`\\:?#]/.test(url) || /%(?:00|0a|0d|22|27|3c|3e|5c)/i.test(url)) return '';
    return /\.(?:svg|png|jpe?g|webp|gif|avif)$/i.test(url) ? url : '';
  }

  function fixedUrl(name, fallback) {
    const key = text(name).replace(/\.(?:svg|png)$/i, '');
    return (own(assets, key) && relativeImage(assets[key])) || assets[fallback];
  }

  function overrideUrl(key) {
    return own(overrides, key) ? relativeImage(overrides[key]) : '';
  }

  function image(url, className, alt) {
    const classValue = ['art-image', classes(className)].filter(Boolean).join(' ');
    return '<img class="' + escape(classValue) + '" src="' + escape(url) + '" alt="' +
      escape(alt) + '" loading="lazy" decoding="async" draggable="false">';
  }

  function asset(name, className = '', alt = '') {
    return image(fixedUrl(name, 'brand-pin'), className, text(alt));
  }

  function scene(point, className = '') {
    const item = point && typeof point === 'object' ? point : {};
    const cat = text(item.cat) || '打卡';
    const categoryId = own(categories, cat) ? categories[cat] : 'category-checkin';
    const url = overrideUrl('place:' + text(item.id)) || fixedUrl(categoryId, 'category-checkin');
    return image(url, className, cat + '地点插画');
  }

  function hash(value) {
    let result = 2166136261;
    for (const char of text(value)) {
      result ^= char.codePointAt(0);
      result = Math.imul(result, 16777619);
    }
    return result >>> 0;
  }

  function reward(prize, className = '') {
    const item = prize && typeof prize === 'object' ? prize : {};
    const id = text(item.id);
    const defaultKey = id.startsWith('souvenir:') ? id : 'souvenir:' + id;
    const assetKey = text(item.assetKey) || defaultKey;
    const seed = hash(assetKey + '|' + id);
    const name = text(item.name) || '探索纪念章';
    const iconSrc = global.PixelIcons ? global.PixelIcons.url(text(item.icon) || 'pin') : '';
    // 正式奖励应由 Rewards 提供每地点唯一 code；缺省值仍与地点 ID 稳定绑定。
    const code = text(item.code) || 'EXP-' + seed.toString(36).toUpperCase().padStart(7, '0');
    const title = name + ' · ' + code;
    const classValue = ['art-reward', classes(className)].filter(Boolean).join(' ');
    const url = overrideUrl(assetKey) || (assetKey !== defaultKey ? overrideUrl(defaultKey) : '');

    if (url) {
      // 覆盖图仍显示唯一编号，便于收藏核对；图片本身由正式素材决定。
      return '<span class="' + escape(classValue) + ' art-reward-custom" role="img" aria-label="' +
        escape(title) + '">' + image(url, 'art-reward-image', name) +
        '<span class="art-reward-code">' + escape(code) + '</span></span>';
    }

    // 像素纪念章：金色奖章底图 + 地点/分类像素图标叠加 + 唯一编号；每地点靠编号与图标区分。
    const medalUrl = assets.medal;
    const pixelClass = ['art-reward', 'art-reward-pixel', classes(className)].filter(Boolean).join(' ');
    return '<span class="' + escape(pixelClass) + '" role="img" aria-label="' + escape(title) + '">' +
      '<span class="art-reward-medal">' +
      '<img class="art-reward-image" src="' + escape(medalUrl) + '" alt="" width="16" height="16" loading="lazy" decoding="async" draggable="false">' +
      (iconSrc ? '<img class="art-reward-icon" src="' + escape(iconSrc) + '" alt="" width="16" height="16" loading="lazy" decoding="async" draggable="false">' : '') +
      '</span>' +
      '<span class="art-reward-code">' + escape(code) + '</span>' +
      '</span>';
  }

  global.Art = { categories, assets, overrides, scene, asset, reward };
})(window);
