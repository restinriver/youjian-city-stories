# 又见 · 像素风城市打卡地图

「又见」是一个基于**地图定位**的城市打卡签到网页应用。打开定位后，走进真实地点（公园、博物馆、老字号小吃街、地铁枢纽……）的范围内上传一张照片完成「照片打卡」，领取**金币**、**经验**与该地点**独有的像素纪念章**，在「地点藏品」里随时回看。在这之上还有像素风 · 中世纪魔法异世界玩法「**异界远征**」；全站为像素风**双主题**（默认深色「**暗夜魔幻**」/ 一键切换浅色「**羊皮纸亮调**」），含 PWA（可添加到主屏幕、离线缓存）。

> 当前对外版本：**V1.4.0**（Android `versionName` 1.4.0 / `versionCode` 10；本地状态结构仍为 `version 7`）。
>
> 网站已从旧名「图打卡」更名为「又见」；坐标、地点字段与地图显示已统一，见下文「坐标与数据约定」。
>
> 在线版本：<https://restinriver.github.io/youjian-city-stories/>（GitHub Pages 自动部署，见 `.github/workflows/pages.yml`）。

---

## 一、怎么跑起来

网页版无需编译，任意静态服务器 + 现代浏览器即可（推荐 Chrome / Edge / Safari），手机与电脑都能用。

```bash
# 任选其一
node tools/serve.mjs 8090     # 自带极简静态服务器
npx --yes serve . -l 8080     # 或 serve
python -m http.server 8080
```

然后打开 `http://localhost:8090`。手机调试时用 `http://<电脑局域网IP>:8090`。

> ⚠️ 定位在 **`localhost` 或 `https`** 下才可用。直接双击 `index.html`（`file://`）可能拿不到定位权限。

**免定位演示**：访问 `http://localhost:8090/?demo=1`，自动模拟定位并联网拉取附近地点，可直接点「签到」看完整效果。

---

## 二、核心功能

| 功能 | 说明 |
|---|---|
| 🔐 定位授权 | 首屏「开启定位」申请权限；已授权时静默续用 |
| 🗺️ 地图 | Leaflet 地图：我的位置蓝点、打卡点像素图钉与签到半径 |
| 🎯 智能寻找 | 实时计算最近地点、距离、是否在范围内 |
| ✅ 地理围栏签到 | 进入半径点亮「签到」按钮，点击完成，震动反馈 |
| 🎖️ 地点专属纪念章 | **每个地点一枚唯一纪念章**（稳定 ID 哈希 → 编号 `EXP-xxxxxx`），首次照片打卡永久收进「地点藏品」，不重复、不串号 |
| 🪙 金币奖励 | 原「积分」1:1 改称**金币**（唯一可消费货币）；首次照片打卡 = 地点奖励 + 首访加成（+5），重复照片打卡给 `max(3, round(奖励 / 2))`（24 小时冷却） |
| 🗂️ 图鉴册 | 按 10 个地点类别把地点纪念章编成 10 册；每册显示 已收集 / 册全集，未收集为灰色剪影 + 地点名；首次集齐一册一次性得 50 金币 + 该册册徽 |
| 🗓️ 每日任务 | 每天 3 条（本地 0:00 重置、当日有效）：① 1 次照片打卡 ② 1 个新地点照片打卡 ③ 2 次不同地点照片打卡；完成即领金币（10 / 20 / 10），三条全清再 +20 金币与 +10 经验 |
| 🔥 连签 | 当天完成任意 1 条每日任务即算当日签到，连续天数 +1；中断一天从 1 重新开始 |
| ⬆️ 冒险者等级 | 1–5 级，按**经验**（阈值 0 / 50 / 150 / 300 / 500）；经验来自首次照片打卡 +10、每日任务全清 +10、章节通关 +50；每升 1 级得 1 点**属性点**。旧「按纪念章数 8 级等级」已退役 |
| ⚔️ 异界远征 | 10 个地点类别 = 10 章 = 10 册异世界图鉴（第一版只开「景点」章，其余显示未开放）；节点 = 当前地点库该类别 world === 'otherworld' 的异世界打卡点（册全集口径，随地点库重算）；首次照片打卡点亮节点，重复打卡不重复点亮，到访不计、演示照常；全节点点亮 → 解锁本章大 BOSS NPC → 到地点弹窗战斗 → 战胜大 BOSS 即通关（原一次性 +200 金币 +50 经验 +2 属性点挪到首杀发放，只发一次）；5 个 BOSS NPC 全在景点章（1 大 4 小，小 BOSS 可选挑战、首杀 +50 金币 +20 经验 +1 属性点） |
| ⚔ 属性点与战斗 | 攻 / 防 / 运三项，初始 0；每升 1 级 + 故事任务 / BOSS 首杀奖励属性点，可自由分配（第一版不可洗点）。**属性强度 = 攻×2 + 防×1 + 运×3**；盲打不显示 BOSS 强度，盲打随机 `random(0, 运×2)` 计入有效属性强度，模糊提示正确率 50% + 5%×运（封顶 95%）；每挑战一次系数 1 + 0.1×次（封顶 2.0），同系数拉长原地停留与冷却；打输扣当前金币 10%（最少 5，不够扣到 0）、冷却 2/4/6/9/18 小时、记讨伐记录 |
| 🏰 异世界地图 | 首页地图一键「现实地图 ↔ 异世界地图」；异世界地图只显示按当前定位在 5 km 内确定性生成的 80 个异世界打卡点（10 类别、架空地名、避开现实 POI，写入 pointsDB 固定，world: otherworld），现实地图照旧显示现实地点库；底图 MapLibre GL JS + OpenFreeMap 矢量瓦片 + 自定义架空世界 style JSON（保留真实路网几何，地名 / 路名按 feature id 换成「霜语林」「风渡岭」；懒加载、WGS-84 不做 GCJ 转换、带 attribution；WebGL 不可用回退 CSS 滤镜皮）；专版像素图钉 / NPC 头像 / BOSS 与地图装饰走 assets/pixel/otherworld/ |
| 🧭 NPC 故事任务 / 好友同行 | 当前定位在 NPC 半径内才能对话；每个 NPC 有身份介绍与 3–5 句轮换台词（任务 / 好友 / BOSS 各一套）；NPC 弹窗与打卡面板带「导航」按钮（走 MapView.showRoute）；任务 NPC 给 1 条一次性故事任务（去指定异世界打卡点照片打卡），完成领 30 金币 +10 经验 +1 属性点，该 NPC 成为好友；最多带 1 位同行，同行时属性强度 + 伙伴强度 10 |
| 🍺 酒馆（异世界模式旅迹） | 切到异世界地图时「旅迹」页签变为「酒馆」：悬赏板（5 个 BOSS 悬赏单 + 故事任务 + 讨伐记录）、常客（本地用户名单）、故事墙（发现打卡帖 6 条随机 + 换一批）；词条换成日漫中世纪异世界风，切回现实地图恢复旅迹 |
| 🐾 异世界图鉴 | 独立于图鉴册的第二套收集：每个地点首次照片打卡得一只异世界生物（按地点 id 派生，同地点固定同种）；按 10 类别分 10 册，第一版只做「景点」册；未获得的显示灰色剪影与名字 |
| 🛒 异世界商店 | 第一版 3 件纯外观：称号「见习魔法师」50 金币、称号「屠龙者」200 金币、头像框「星尘」80 金币；金币不足不能买并提示；已购可装备并显示；无属性加成、不抽奖、不退款 |
| 🎨 双主题切换 | 顶栏按钮一键切换：默认深色「**暗夜魔幻**」（深蓝 / 深紫底 + 金色描边 + 暖光橙点缀）与浅色「**羊皮纸亮调**」（米黄纸面 + 墨绿 + 蜡封红）；选择存 `localStorage` 的 `youjian_theme` 并沿用，只手动切换、不跟随系统；覆盖全部页签与弹窗，`meta theme-color` 与 `color-scheme` 随主题同步；两套主题正文对比度满足 WCAG AA，动效尊重系统「减少动态效果」；浅色主题下顶栏标题阴影只投右下角 |
| ✦ 本地轻社交（旅迹） | 重单机、轻社交：按 10 个地点类别各生成 1 个**本地用户**（名字 / 类别像素头像 / 一句话，纯本机、不联网、不写 state）；「**发现**」随机播放 6 条本地用户打卡帖——只显示地点 tag、描述与「心情：模拟心情」，**无照片**，可「换一批」重抽，卡片 BOUNCE 弹入（尊重减少动态效果）；「关注」只关注本地用户，「我的旅迹」保留自己的照片打卡；无「已收藏」筛选 / 收藏按钮，无示例账户与示例帖子 |
| 🕘 历史记录 | 最近 200 条签到时间线 |
| 🚩 模拟定位 | 拖动橙色标记瞬移测试，无需走动 |
| ➕ 自建打卡点 | 在地图点「＋ 新建打卡点」锁定当前定位。填写名称、选填描述（最多 280 字符），可上传 1 张地点照片（最大 20 MB）。在地图图钉或「探索 → 我创建的」可查看、改名、编辑描述、更换或移除照片。编辑保留原坐标，模拟创建的地点标记为「模拟」 |
| 🏃 定位舞者     | 我的位置脚下常驻一个像素风小人，随定位脉搏原地跑动（支持系统“减少动态效果”自动暂停） |
| 🔐 后台到访    | **Android APK** 特性：锁屏也可持续记录「到访」（20s 停留、精确 ≤80m）；入口在**首页地图 → ⚙ 功能选项**，网页版明确展示能力边界 |
| 🌐 自动联网生成 | 定位后自动从 OpenStreetMap 拉取周边 POI 并生成打卡地点（无需点击；5 km 查询半径、最多 240 个）；定位 / 联网刷新后同时确保异世界打卡点已生成（同区同结果，固定写入地点库） |
| 💾 本地持久化 | 地点资料保存在 `localStorage`，照片经压缩后存入 `IndexedDB`。可在「我的」导出完整备份，或绑定个人云端并启用自动备份 |

自建地点照片用于回看。领取金币、经验和纪念章仍需在围栏内点「上传照片打卡」。改名、换图会同步更新「想去」清单，历史打卡保留当时的名称与照片。「清空打卡记录」保留自建地点及其地点照片。清除浏览器的站点数据会丢失本机内容，请提前备份。

### 五个页签
- **🗺️ 地图**：定位、新建和编辑打卡点、上传照片打卡、⚙ 功能选项（🔒 锁屏到访打卡）。
- **📍 探索**：按名称或描述搜索地点，在「我创建的」里可随时编辑自建点。
- **✦ 旅迹**：本地轻社交——按类别区分的本地用户故事条、「发现」随机播放 6 条只含 tag / 描述 / 模拟心情的本地打卡帖（可「换一批」）、「关注」本地用户与「我的旅迹」照片打卡。
- **🏆 藏品**：每日任务、冒险者等级与金币进度、统计、属性点（含属性强度）、异界远征（点亮节点解锁大 BOSS → 战斗通关）、异世界商店、图鉴册、异世界图鉴、**地点藏品墙**、打卡记录。
- **👤 我的**：数据管理（导出 / 导入备份 / 清空记录）与说明。

---

## 三、地点数据与坐标约定

- **不内置地点目录**：原 37 个上海地标目录已删除（含本地缓存，v6 迁移会自动清掉非自建点）。页面只显示**你在的位置**联网拉来的真实地点；`tests/fixtures/catalog.js` 仅供测试。
- **自动联网生成**：`js/poi.js` 通过 Overpass API（免密钥）按 8 扇区 + 类别均衡抓取 5 km 内 OSM 真实 POI，最多 240 个；拿到定位 / 位移 >500m / 距上次 >6h 时自动触发，无需点按钮。
- **安全过滤**：生成前做保守过滤（受限通行/敏感设施/废弃/水域面中心…），并标记 `entranceVerified/accessVerified=false` 与待现场核验提示；地点带来源链接。见 [docs/地点自动生成.md](./docs/地点自动生成.md)。
- **打卡半径**：按类别 55–100m（`RADIUS_BY_CAT`），`normalizePoint` 夹取 25–300m、缺省 70m —— 比旧版（60–400m）收紧一半左右。
- **后台到访**：Android 版通过原生前台定位服务在锁屏下记录「到访」，不代发照片奖励；网页见 [docs/Android后台定位.md](./docs/Android后台定位.md)。
- **坐标系统一**：所有地点与定位一律以 **WGS-84** 存储；仅在高德/腾讯瓦片（GCJ-02）显示时由 `js/geo.js` 的 `wgs2gcj` 转换，拖动模拟点再 `gcj2wgs` 还原。切换 OSM 瓦片时自动按原始 WGS-84 重绘，不产生偏移。
- **字段统一**：任何来源的地点都经 `js/storage.js` 的 `normalizePoint()` 归一化（名称/类别/描述/地址/半径/奖励/坐标系），非法坐标丢弃、半径与奖励夹取。

---

## 四、像素风与素材

- 全站像素风双主题：默认深色「暗夜魔幻」（深蓝 / 深紫底 + 金色描边 + 暖光橙点缀）与浅色「羊皮纸亮调」（米黄纸面 + 墨绿 + 蜡封红）；硬边框、实体投影、点阵字体、像素块图钉与标签；`image-rendering: pixelated`。浅色主题下顶栏「又见 / CITY STORIES」标题阴影只投右下角（`2px 2px`），深色主题保持原样。
- 主题系统：`<html data-theme="dark|light">` + 顶栏 `#btn-theme` 一键切换，`js/theme.js` 负责按钮 / `meta theme-color` / `color-scheme`，`<head>` 内联脚本首屏先设 `data-theme` 防闪；两套 token 都只在 `css/shadcn.css` 的 `:root` 与 `html[data-theme="light"]` 定义。
- shadcn 设计系统层（`css/shadcn.css` + `js/ui-motion.js`，仿 jalovectadeas.cz）：语义 token（`--background/--card/--primary/--border…`）、`data-variant` 组件原语、像素切角、纸面顶栏、Jersey 15 + Instrument Sans 字体、启动 loader、滚动显形、数字滚动、跑马灯。详见 [docs/界面美化-shadcn.md](./docs/界面美化-shadcn.md)。
- 素材：全站用户可见 emoji 与 SVG 已全部换成 16×16 透明底像素 PNG，由 `pixel-search-zh` 从本地 CC0 图库挑选并经 Pixel-Art-Lighter 调光，不联网生图：`assets/pixel/art/` 17 张插画（品牌图钉 / 分类 / 金币 / 空状态 / 定位小人 / 纪念章底图）、`assets/pixel/ui/` 50 个 UI 图标（`js/pixel-icons.js` 统一映射，其中 10 个类别图标兼作**本地用户**头像）、`assets/pixel/` 5 张独立素材（月牙 / 城堡塔 / 巫师帽 / 龙 / 星尘）。旧 `assets/illustrations/*.svg` 仅保留历史文件，页面与离线缓存不再引用。**名称、来源与使用位置见 [素材清单.md](./docs/素材清单.md)**。
- 换正式素材：优先改 `js/pixel-icons.js`（UI 图标）或 `js/art.js` 的 `assets` / `overrides` 映射（插画与纪念章），无需改页面模板。

---

## 五、目录结构

```
地图打卡/
├── index.html              # 页面结构
├── manifest.webmanifest    # PWA 清单
├── sw.js                   # Service Worker(离线缓存)
├── css/style.css           # 像素风样式
├── css/shadcn.css          # shadcn 设计系统层（token / 组件原语 / 动效，仿 jalovectadeas.cz）
├── js/
│   ├── storage.js          # 状态模型(version 7)/归一化/localStorage/旧 v6 迁移/后台到访队列
│   ├── theme.js            # 双主题切换：data-theme / meta theme-color / color-scheme / localStorage youjian_theme
│   ├── pixel-icons.js      # 像素 UI 图标统一映射（PixelIcons.img/url）
│   ├── geo.js              # 定位/距离/WGS-84 ↔ GCJ-02 转换/模拟定位/过期过滤
│   ├── poi.js              # Overpass 真实 POI 自动生成与扇区均衡(含安全过滤)
│   ├── rewards.js          # 金币/经验/冒险者等级/属性强度/NPC/BOSS 战斗/故事任务/同行/讨伐记录/异界远征/异世界图鉴/异世界商店/图鉴册/每日任务/纪念章
│   ├── map.js              # 地图、标记、光圈(显示层 GCJ-02 转换)、定位小人、异世界 MapLibre 底图与 NPC 层
│   ├── art.js              # 素材映射 + 纪念章 SVG 生成
│   ├── point-editor.js     # 当前位置新建、图文预览与编辑
│   ├── media.js            # 图片校验、压缩和加载
│   ├── cloud.js            # 专属云服务器备份客户端
│   ├── community.js        # 个人资料、照片打卡、本地用户 / 发现随机播放、旅迹互动与云配置界面
│   ├── background.js       # Android 原生桥：状态/启停/到访队列(drain/ack)
│   ├── ui-motion.js        # 动效层：启动 loader / 滚动显形 / 数字滚动（无依赖）
│   └── app.js              # 主逻辑:页签/签到/渲染/功能选项面板
├── android/                # Android 壳(WebView + 前台定位服务)
├── docs/                   # 文档：地点自动生成 / Android 后台定位 / 界面美化 / 优化建议 / 素材清单 / adr / agents
├── assets/illustrations/   # 旧手绘 SVG（仅历史保留，页面与 sw.js 不再引用）
├── assets/pixel/           # 像素素材（CC0 · pixel-search-zh + Pixel-Art-Lighter）：art/ 插画 + ui/ 图标 + 5 张独立素材
├── assets/icon-*.png       # PWA 图标
├── tools/                  # 像素素材生成、静态服务器、android 资产同步、引用检查（check.cjs 统一入口）
├── tests/                  # 自测：test_core（含 codex/daily/streak/level/attributes/expedition/otherworld/otherworld_map/shop/wrapup/theme/assets/local_social）/ test_generation / test_network
├── tests/fixtures/         # 仅测试夹具：旧上海地标目录（不再进入页面）
├── README.md
├── GLOSSARY.md             # 领域词表
└── AGENTS.md               # Agent 约定（issue tracker / triage / domain docs）
```

---

## 六、演示 / 自测提示

1. 打开 `?demo=1` 或点「开启定位」。
2. 点「＋ 新建打卡点」，输入名称和描述、选择地点照片并保存。刷新后到「探索 → 我创建的」查看、修改图文。
3. 在范围内点「上传照片打卡」，提交打卡照片后会弹出该地点唯一编号的纪念章，并结算金币 / 经验；可在「藏品」查看异界远征、异世界图鉴、异世界商店与地点藏品。
4. 定位后会自动联网拉取周边地点；首页地图 → ⚙ 功能选项 → 🔒 锁屏到访打卡（Android 版可锁屏记录到访）。

运行 `node tests/test_core.cjs` 可验证地点坐标、编辑冲突、照片换存失败回滚、备份恢复和旧数据兼容，并串联金币 / 经验 / 冒险者等级 / 属性强度 / NPC / BOSS 战斗 / 故事任务 / 同行 / 讨伐记录 / 异界远征 / 异世界图鉴 / 异世界商店 / 收尾回归。
完整检查：`node tools/check.cjs`（默认全量 = JS 语法 + test_core + check_refs + check_css_tokens + test_generation + test_network；`--fast` = JS 语法 + test_core + check_refs + check_css_tokens）；`.githooks/pre-commit` 已通过 `git config core.hooksPath .githooks` 启用。

---

## 七、安装为 App

- **Android 前台服务版（推荐，锁屏可记到访）**：`android/` 目录已附带 WebView + 前台定位服务壳。当前 Android 版本 **V1.4.0**（`android/app/build.gradle`：`versionName '1.4.0'` / `versionCode 10`）。`node tools/sync_android.mjs` 同步网页资产，再用 Gradle/Android Studio 打包（见 [docs/Android后台定位.md](./docs/Android后台定位.md)）。
- **PWA**：菜单 →「添加到主屏幕 / 安装应用」。Android/Chrome、iOS/Safari 均可，但 **PWA 拿不到锁屏后台定位**。

## 八、更多路线

见 [优化建议.md](./docs/优化建议.md)：Capacitor / React Native / Flutter 三条路线，以及后端反作弊、合规等生产级建议。

## 九、高德地图接入（V1.4.0 · 路线 B）

现实地图改为**高德 JS API 2.0**（双容器 `#map-amap`；异世界地图继续 Leaflet + MapLibre），POI / 路线 / 行政区划走**高德 Web 服务 API**。
**BYOK**：在「我的 → 高德地图密钥」填 `JS API key` / `securityJsCode` / `serviceHost`（存 localStorage；开源版本不带任何 key）；不填或加载失败 → 旧 Leaflet 免 key 地图 + 一行提示。
路线支持 出行方式 步行（默认）/ 骑行 / 驾车；POI 只进内存 `POI.nearby`、不落 state / 不备份；打卡时留档进 `pointsDB`（`amap:` id）。行政区划给出「当前区」与异世界领地。
地图动作栏「路线」按钮 → 自定义路线规划（按序添加 起点 / 途经点 / 终点，可插「我的位置」），现实 / 异世界地图都可用。
`tools/cloud-server.mjs` 加 `/_AMapService` 轻代理（`securityJsCode` 只在服务端拼 `jscode`）；Android CSP `script-src` 加 `https://webapi.amap.com`。详见 [ADR-0008](./docs/adr/0008-amap-route-b.md)。
