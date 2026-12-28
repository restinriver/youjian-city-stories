# ADR-0008 · 接入高德地图（路线 B）· V1.4.0

2026-12-27 的 /grill-with-docs 六轮访谈确认：现实地图走 **路线 B** —— 高德 **JS API 2.0** 做现实地图（取代 Leaflet 底图），高德 **Web 服务 API** 做 POI / 路线 / 行政区划；异世界地图继续 MapLibre）。不上架、GitHub 开源；密钥 **BYOK**（默认不带任何 key）。

## Considered Options

- **路线 A**：继续 Leaflet + 高德免 key 瓦片 + OSM Overpass（现状）→ 放弃（路径不准、要素少）。
- **路线 B**：高德 JS API 2.0 现实地图 + Web 服务 API POI / 路线 / 行政区划，异世界地图保持 MapLibre（**采纳**）。
- **路线 C**：Android 原生高德 SDK（路线 C）→ 放弃（工程化成本、只 Android）。
- POI 触发：6h / 500m → **城市 adcode 变化才自动拉 1 轮**（采纳）；POI 数据 **只进内存 `POI.nearby`**，不落 state / 不备份（采纳）。
- 兜底：**高德失败 → 本地缓存 → OSM → 保留当前目录；AMap 加载失败 / key 无效 → 旧 Leaflet + 提示**（采纳）；**不承诺离线地图**。

## Consequences

- 双容器：现实 = 新 `#map-amap`（高德），异世界 = 原 `#map`（Leaflet + MapLibre）；共用一个 `MapView` façade，`app.js` 调用面不变；切换同步中心 / zoom + resize。
- 新增 `js/map-amap.js`（引擎适配）与 BYOK 设置页（JS API key / securityJsCode / serviceHost + 测试连接）；`tools/cloud-server.mjs` 加 `/_AMapService` 轻代理（securityJsCode 只在服务端拼 `jscode`，前端只拿 `serviceHost`）。
- 新 `tests/test_amap.cjs`；Android CSP `script-src` 加 `https://webapi.amap.com`；`sync_android` 白名单 / `sw.js` / `check_refs` 同步。
- state 仍 **version 7**（只加默认字段，不写迁移）；对外 **V1.4.0**（Android versionName / versionCode 递进）。
- 合规：高德 POI 不落盘（除打卡留档）/ 不进备份 / 不随仓库；页面展示「© 高德地图」；不批量抓取。
- 用户待办：另申请「Web端 (JS API)」key + securityJsCode（与 Web 服务 key 不通用）；重置聊天里泄露的 Web 服务 key。
- 参考（GitHub）：`AMap-Web/amap-skills`（高德官方 JSAPI Skills：routing.md / security.md 的插件路线写法与 `_AMapSecurityConfig` 约定）、`amap-demo/web-route-base-on-geolocation-and-placesearch`（官方移动端路线规划 demo）；路线优先走 `AMap.Walking / AMap.Riding / AMap.Driving` 插件、Web 服务 REST 兜底并带 `jscode`。
