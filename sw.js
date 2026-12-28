/* 仅缓存本站静态资源；云备份、鉴权请求和第三方 API 均直达网络。 */
const CACHE = 'youjian-v10-pixel-font-20261227-amap-v140-r5';
const ASSETS = [
  './', './index.html', './css/style.css', './css/shadcn.css', './js/storage.js', './js/geo.js',
  './js/poi.js', './js/rewards.js', './js/map-amap.js', './js/map.js', './js/art.js', './js/media.js', './js/cloud.js',
  './js/background.js', './js/community.js', './js/point-editor.js', './js/pixel-icons.js', './js/theme.js', './js/ui-motion.js', './js/app.js', './manifest.webmanifest', './assets/icon-192.png', './assets/icon-512.png',
  './assets/fonts/fusion-pixel-12px-proportional-zh_hans.woff2',
  './assets/fonts/jersey-15-latin.woff2', './assets/fonts/instrument-sans-latin.woff2',
  './assets/pixel/art/brand-pin.png', './assets/pixel/art/category-scenic.png', './assets/pixel/art/category-food.png',
  './assets/pixel/art/category-sport.png', './assets/pixel/art/category-study.png', './assets/pixel/art/category-shopping.png',
  './assets/pixel/art/category-coffee.png', './assets/pixel/art/category-culture.png', './assets/pixel/art/category-fun.png',
  './assets/pixel/art/category-transit.png', './assets/pixel/art/category-nature.png', './assets/pixel/art/category-checkin.png',
  './assets/pixel/art/coin.png', './assets/pixel/art/empty-map.png', './assets/pixel/art/empty-collection.png',
  './assets/pixel/art/runner.png', './assets/pixel/art/medal.png',
  './assets/pixel/wizard-hat.png', './assets/pixel/dragon.png', './assets/pixel/stardust.png',
  './assets/pixel/castle-tower.png', './assets/pixel/crescent-moon.png', './assets/pixel/theme-light.png',
  './assets/pixel/ui/arrow-right.png', './assets/pixel/ui/astronaut.png', './assets/pixel/ui/beetle.png',
  './assets/pixel/ui/bird.png', './assets/pixel/ui/butterfly.png', './assets/pixel/ui/calendar.png',
  './assets/pixel/ui/camera.png', './assets/pixel/ui/cart.png', './assets/pixel/ui/cat.png',
  './assets/pixel/ui/category-coffee.png', './assets/pixel/ui/category-culture.png', './assets/pixel/ui/category-food.png',
  './assets/pixel/ui/category-fun.png', './assets/pixel/ui/category-nature.png', './assets/pixel/ui/category-scenic.png',
  './assets/pixel/ui/category-shopping.png', './assets/pixel/ui/category-sport.png', './assets/pixel/ui/category-study.png',
  './assets/pixel/ui/category-transit.png', './assets/pixel/ui/check.png', './assets/pixel/ui/cloud.png',
  './assets/pixel/ui/coin.png', './assets/pixel/ui/compass.png', './assets/pixel/ui/eagle.png',
  './assets/pixel/ui/fairy.png', './assets/pixel/ui/fire.png', './assets/pixel/ui/flag.png',
  './assets/pixel/ui/fox.png', './assets/pixel/ui/gear.png', './assets/pixel/ui/gift.png',
  './assets/pixel/ui/heart.png', './assets/pixel/ui/leaf.png', './assets/pixel/ui/lightning.png',
  './assets/pixel/ui/lock.png', './assets/pixel/ui/map.png', './assets/pixel/ui/medal.png',
  './assets/pixel/ui/party.png', './assets/pixel/ui/paw.png', './assets/pixel/ui/pin.png',
  './assets/pixel/ui/pushpin.png', './assets/pixel/ui/repeat.png', './assets/pixel/ui/robot.png',
  './assets/pixel/ui/rock.png', './assets/pixel/ui/slime.png', './assets/pixel/ui/snowflake.png',
  './assets/pixel/ui/sunflower.png', './assets/pixel/ui/swords.png', './assets/pixel/ui/target.png',
  './assets/pixel/ui/trophy.png', './assets/pixel/ui/user.png',
  './assets/pixel/otherworld/ow-pin-scenic.png', './assets/pixel/otherworld/ow-pin-food.png',
  './assets/pixel/otherworld/ow-pin-sport.png', './assets/pixel/otherworld/ow-pin-study.png',
  './assets/pixel/otherworld/ow-pin-shopping.png', './assets/pixel/otherworld/ow-pin-coffee.png',
  './assets/pixel/otherworld/ow-pin-culture.png', './assets/pixel/otherworld/ow-pin-fun.png',
  './assets/pixel/otherworld/ow-pin-transit.png', './assets/pixel/otherworld/ow-pin-nature.png',
  './assets/pixel/otherworld/ow-npc-passerby.png', './assets/pixel/otherworld/ow-npc-task.png',
  './assets/pixel/otherworld/ow-npc-friend.png', './assets/pixel/otherworld/ow-boss-big.png',
  './assets/pixel/otherworld/ow-boss-small.png', './assets/pixel/otherworld/ow-deco-castle.png',
  './assets/pixel/otherworld/ow-deco-tower.png', './assets/pixel/otherworld/ow-deco-forest.png',
  './assets/pixel/otherworld/ow-deco-moon.png', './assets/pixel/otherworld/ow-deco-compass.png',
  './assets/pixel/otherworld/ow-deco-tavern.png', './assets/pixel/otherworld/ow-deco-signpost.png',
  './assets/pixel/otherworld/ow-deco-windmill.png',
  './assets/pixel/otherworld/ow-tab-tavern.png',
  './assets/pixel/otherworld/ow-landmark-capital.png', './assets/pixel/otherworld/ow-landmark-town.png',
  './assets/pixel/otherworld/ow-landmark-temple.png', './assets/pixel/otherworld/ow-landmark-ruin.png',
  './assets/pixel/otherworld/ow-landmark-forest.png', './assets/pixel/otherworld/ow-landmark-lake.png',
  './assets/pixel/otherworld/ow-landmark-camp.png'
];
self.addEventListener('install', event => { self.skipWaiting(); event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('youjian-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('Authorization') || url.pathname.includes('/api/')) return;
  const isStatic = ASSETS.some(asset => new URL(asset, self.registration.scope).pathname === url.pathname) || url.pathname.includes('/assets/pixel/');
  if (req.mode !== 'navigate' && !isStatic) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(req);
      if (response.ok) { const key = req.mode === 'navigate' ? './index.html' : req; await cache.put(key, response.clone()).catch(() => {}); }
      return response;
    } catch (_) {
      const hit = await cache.match(req.mode === 'navigate' ? './index.html' : req);
      return hit || new Response('资源离线暂不可用', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});
