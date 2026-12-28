# 异世界地图 V1.3.1 修订：异世界打卡点独立生成 + 架空世界地图

2026-12-27 用户验收 V1.3.0 后提出 5 条改版：① 专版像素素材（pixel-search-zh + pixelatlas 工坊）；② 异世界地图去掉现实打卡地，改为随机生成**异世界打卡点**；③ NPC 对话要 NPC 半径内、加 NPC 导航、对话内容更丰富；④ 底图仍是现实世界名，要**架空世界地图**；⑤ zoom 控件上移。它推翻 V1.3.0 的 Q6「打卡点复用现实地点库」与 Q2/Q19 的底图样式（改 ID20–ID25）。

## Considered Options

- 异世界打卡点：**定中心种子 5 km 内随机 80 个、写入 pointsDB 固定（采纳）** / 临时随机不落库 / 复用现实 POI 改名。
- 架空地图：**保留真实路网几何 + 全部换架空地名（采纳）** / 只隐藏真名 / 完全随机地形（导航就废）。
- zoom：**bottomleft margin-bottom 196→300px（采纳）** / 挪 top-left。
- 素材：**pixel-search-zh 挑 + pixelatlas 工坊调，出 assets/pixel/otherworld/（采纳）**。

## Consequences

- 异界远征节点 / 异世界图鉴册全集改为 `world === 'otherworld'` 的景点；现实地点库仍属现实地图。
- 新 state 字段（异世界打卡点）写入 pointsDB，带 `world` 标记；state 仍 version 7，对外 V1.3.1。
- 新增 `assets/pixel/otherworld/` 素材、进 sw.js 缓存与素材清单。
