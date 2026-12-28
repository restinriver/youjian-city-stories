# 异世界地图 + NPC 讨伐：异界远征改造成骨架，底图换 MapLibre 矢量样式

2026-12-26 的 `/grill-with-docs` 访谈决定：在首页地图加「现实地图 ↔ 异世界地图」一键切换，异世界地图沿用现实坐标与地点库，底图换成 **MapLibre GL JS + OpenFreeMap 矢量瓦片 + 自定义 style JSON**（`@maplibre/maplibre-gl-leaflet` 挂回现有 Leaflet，WebGL 不可用回退 CSS 滤镜皮）；**NPC** 本地确定性派生（每 `real` POI 1 个，按 id 哈希分路人 / 任务 / 好友）；把**异界远征**的「打 Boss」改造成到 **BOSS NPC** 处弹窗**战斗**（**通关** = 全节点点亮 + 战胜**大 BOSS NPC**）；**属性点**从「纯面板」升级为**属性强度**（攻×2 + 防×1 + 运×3，盲打手气 + 模糊提示），并新增**故事任务** / **好友同行** / **讨伐记录** / **酒馆**（旅迹在异世界模式下的形态）。第一版只开「景点」章（1 大 4 小 BOSS）；拉取半径 3 → 5 km、上限 160 → 240；state 仍 version 7，对外 **V1.3.0**。它推翻 ADR-0003 / 异界远征 ID4「不做战斗系统、打 Boss = 点亮最后节点」与 ID8「属性点纯面板、不参与判定」两条。

## Considered Options

- 底图：CSS 滤镜换皮（被否）／客户端像素化 OSM 栅格（被否）／客户端 Overpass 自绘（被否）／**MapLibre GL JS + OpenFreeMap 矢量瓦片 + 自定义 style JSON + maplibre-gl-leaflet 桥（采纳）**／商业 style + key（淘汰）。
- 异界远征：原样不动 ／ **改造成骨架（采纳）**。
- NPC 来源：**本地按 POI id 哈希派生（采纳）**／联网 AI 生成（否，违背 ADR-0002）／预置静态表（否）。
- 属性：纯面板（旧） ／ **属性强度 = 加权 + 盲打随机 + 运的提示正确率（采纳）**。
- 「打 Boss」一词：旧词让位「章节通关」，新 BOSS NPC 专用「打 Boss」。
- 酒馆：**只改词 + 改皮，悬赏板 / 故事墙重做（采纳）**。
- 半径：**5 km + 上限 240（采纳）**。

## Consequences

- 新增色值 / 字体 glyph 走 MapLibre style JSON，不写现有 CSS token 字面色（`check_css_tokens` 仍要过）。
- 新 state 字段以默认值补、不写 v7→v8 迁移；导出 / 导入 / 清空仍覆盖新字段。
- 新模块拆文件、测试只走 rewards 公开 API（沿用 vm 沙盒 + 假时钟）。
- 覆盖 ADR-0003 的「不做战斗系统」与「属性点不参与判定」；`GLOSSARY.md` 已同步（属性强度、大/小 BOSS NPC、异世界地图、酒馆系列词）。
- 数值（权重、阈值、时间、奖励、正确率）全为可调默认值。
