# 界面美化 · shadcn 设计系统层（双主题：暗夜魔幻 / 羊皮纸亮调）

> 目标：用 shadcn 的**设计 token + 组件原语**思路，把「又见」全站换肤为
> **双主题**：默认深色「**暗夜魔幻**」（深蓝 / 深紫底 + 金色描边 + 暖光橙点缀），
> 顶栏一键切换浅色「**羊皮纸亮调**」（米黄纸面 + 墨绿 + 蜡封红），
> 并由设计 token 统一驱动页面底色、卡片、文字、按钮与弹窗，同时保留
> 台阶缓动 / 加载屏 / 滚动显形 / 数字滚动 / 跑马灯等动效节奏。

## 为什么是「一层 CSS」而不是装 shadcn/ui

shadcn/ui 是 React + Tailwind 的组件库。本项目是**无构建**的静态站
（`index.html` + 原生 JS + 单个 `style.css`），没法直接安装它的组件。

所以这里落地的是 shadcn 真正可移植的三件事，落在一个新的 CSS 文件
[`css/shadcn.css`](../css/shadcn.css)（在 `style.css` 之后加载）：

1. **语义 token** —— `--background / --foreground / --card / --primary / --secondary /
   --muted / --accent / --destructive / --border / --input / --ring / --radius`
2. **组件原语** —— `.sh-btn` / `.sh-badge` / `.sh-separator` / `.sh-skeleton` /
   `.sh-kbd` / `.sh-window`，用 `data-variant`、`data-size` 选变体（等价 shadcn 的 `variant` prop）
3. **统一约定** —— `--radius: 0`（像素风直角）、`--ring` 焦点环、`steps()` 台阶缓动

## 调色板（双主题：深色 暗夜魔幻 / 浅色 羊皮纸亮调）

### 深色 · 暗夜魔幻（`:root`，默认）

| token | 值 | 用在 |
|---|---|---|
| `--background` / `--night-deep` | `#0c1124` / `#090d1c` | 页面深蓝夜空底 / 屏幕底 |
| `--paper` | `#10152c` | 应用主底（页签 / 弹窗面板） |
| `--paper-2` | `#1f1a3e` | 次级底 / 输入框底（深紫） |
| `--card` | `#171d3a` | 卡片面 |
| `--foreground` | `#f3ecd9` | 正文（深底上对比度 ≥ 12:1） |
| `--ink` / `--border` | `#d9b25c` | 金色描边 / 硬边框 / 反色块 |
| `--ink-soft` / `--muted-foreground` | `#c5bcdd` | 次要文字（对比度 ≥ 8:1） |
| `--line` | `#6f5b36` | 金褐分隔线 / 虚线 |
| `--primary` | `#f2a04a` | 暖光橙强调（文字 / 进度 / 交互） |
| `--primary-2` | `#8d7bf0` | 奥术紫（就绪按钮 / 进度条 / 完成态） |
| `--accent` | `#e8bb5c` | 金色高光面（主按钮 / 当前页签 / 徽章；配深色 `--accent-foreground`） |
| `--sun` / `--dusk` | `#f2a04a` / `#e88aa0` | 暖色点缀（星点 / 彩带） |
| `--danger` / `--destructive` | `#e06176` / `#c93b52` | 警示与危险操作 |
| `--sky` / `--sky-soft` | `#1b2146` / `#161a36` | 跑马灯底 / 加载屏波光 |

### 浅色 · 羊皮纸亮调（`html[data-theme="light"]`）

| token | 值 | 用在 |
|---|---|---|
| `--background` / `--night-deep` | `#f4e8cd` / `#e9d9b4` | 页面米黄纸面底 / 屏幕底 |
| `--paper` | `#f8f0dc` | 应用主底（页签 / 弹窗面板） |
| `--paper-2` | `#eadcbd` | 次级底 / 输入框底 |
| `--card` | `#fbf4e3` | 卡片面 |
| `--foreground` | `#2b2418` | 正文（墨色；纸面上对比度满足 WCAG AA） |
| `--ink` / `--border` | `#3d5a4a` | 墨绿描边 / 硬边框 / 反色块 |
| `--ink-soft` / `--muted-foreground` | `#5e5240` | 次要文字（对比度 ≥ 4.5:1） |
| `--line` | `#8b7a5a` | 褐金分隔线 / 虚线 |
| `--primary` | `#1f6b4f` | 墨绿强调（文字 / 进度 / 交互） |
| `--primary-2` | `#1f6357` | 深墨绿（就绪按钮 / 进度条） |
| `--accent` | `#a8322a` | 蜡封红高光面（主按钮 / 当前页签 / 徽章；配浅色 `--accent-foreground`） |
| `--destructive` | `#a3281f` | 警示与危险操作 |
| `--shadow-ink` | `#3a2f1f` | 硬实体投影 |

`style.css` 里原有的变量（`--paper` / `--ink` / `--primary` / `--accent` 等）
在 `shadcn.css` 的 `:root` 里被**同名重映射**到深色表；`html[data-theme="light"]`
用同一组变量名一一对位覆盖为浅色表。两套主题下组件规则都不写字面色
（`tools/check_css_tokens.cjs` 基线为 0），所以整套界面（5 个页签 + 弹窗）自动统一。

**切换机制**：`<html data-theme="dark|light">`，默认 `dark`。顶栏 `#btn-theme`
（`aria-label` / `aria-pressed`）由 `js/theme.js` 绑定，点击在深色 / 浅色间切换；
选择只存 `localStorage` 的 `youjian_theme`，**只手动切换、不跟随 `prefers-color-scheme`**，
也不写进 state（state 仍 `version 7`）。`<head>` 内联脚本在样式表之前先设 `data-theme`
防首屏闪色；切换时同步 `<meta name="theme-color">`（`#0c1124` / `#f4e8cd`）与 `color-scheme`。

## 像素素材（CC0 · pixel-search-zh + Pixel-Art-Lighter）

全站用户可见素材已全部换成 16×16 透明底像素 PNG：从本地 CC0 图库用 `pixel-search-zh`
挑选，再用 Pixel-Art-Lighter v3.6.1 生成法线 / 光照遮罩，设暖橙点光
（`#ffb469`，环境光 32%，亮度 3.0）导出；不联网生图。

| 目录 | 数量 | 内容 |
|---|---|---|
| `assets/pixel/art/` | 17 | 品牌图钉、分类插画、金币、空状态、定位小人、纪念章底图（`js/art.js` 映射） |
| `assets/pixel/ui/` | 50 | 分类（兼作本地用户头像）/ 页签 / 按钮 / 状态 / 异世界生物等 UI 图标（`js/pixel-icons.js` 映射） |
| `assets/pixel/` | 5 | `crescent-moon.png`（加载屏 & 主题按钮）、`castle-tower.png`、`wizard-hat.png`、`dragon.png`、`stardust.png` |

- 页面源码不再出现 emoji 字符与装饰性符号字形（`\p{So}`），也不再有内联 / 生成型 SVG；旧 `assets/illustrations/*.svg`
  仅作历史保留，页面与 `sw.js` 均不再引用。
- 全部像素素材已加入 `sw.js` 离线缓存清单（`ASSETS`，`CACHE = youjian-v10-pixel-font-20261226-otherworld`）。
- 完整清单（文件、用途、图库编号）见 [素材清单.md](./素材清单.md)。

## 字体（本地 woff2，离线可用）

| 用途 | 字体 | 文件 |
|---|---|---|
| 展示大字 / 数字 | **Jersey 15**（像素字） | `assets/fonts/jersey-15-latin.woff2` |
| 正文 / 小标签 | **Instrument Sans**（可变字重 400–700） | `assets/fonts/instrument-sans-latin.woff2` |

- 两个文件从参考站的 `@font-face` 取回（Latin 子集），`font-display: swap`；
  中文走系统字体（`PingFang SC → Microsoft YaHei`）回退，与原行为一致。
- 像素字只留给**大号展示**（`.title`、`.hero-points .num`、`.stat .num`、`.reward-points`）；
  小字标签（`.page-kicker` 等）改回 Instrument Sans 加宽字距，避免 9px 像素字糊掉。

## 视觉细节对照

| 参考站 | 这里的实现 |
|---|---|
| `px-corners` 台阶切角 | `clip-path: polygon(…4px 台阶…)`，套在 `.card / .point-card / .modal-card / .checkin-panel / .perm-card / .generator-toolbar / .challenge-card / .compose-card / .feed-card / .souvenir / .search-box` |
| 实心硬边 + 无柔影 | `clip-path` 会裁掉 `box-shadow`，改 `filter: drop-shadow(3px 3px 0 var(--shadow-ink))`（同样硬边） |
| 夜航顶栏 | `.topbar` 深紫渐变底 + 金色下描边；标题用金色 + 暗影 |
| 浅色标题硬阴影 | `html[data-theme="light"] .topbar .title` / `.brand-note` 用 `text-shadow: 2px 2px 0 var(--shadow-ink)`，只投文字右下角；深色主题保持原样 |
| 悬停上浮 `ease-[steps(2)]` | `.point-card / .souvenir / .feed-card:hover { transform: translateY(-2px) }` + `steps()` 过渡 |
| `::selection` 暖橙底深字 | `::selection{background:var(--primary);color:var(--primary-foreground)}` |
| `:focus-visible` 虚线 | `outline:3px dashed var(--ring)` |
| 加载屏 `loading world` + 10 个方块 | `.sh-loader`：12×8 像素格 + `loading 又见` + 10 块进度格 |
| 带地址栏的「窗口卡片」 | `.sh-window` / `.sh-window__bar` / `.sh-window__dots` 原语（按需使用） |

## 动效清单（`js/ui-motion.js`，无依赖）

| 动效 | 触发 | 说明 |
|---|---|---|
| 启动 loader | 首次加载 | 12×8 格按 `(行+列)×28ms` 斜向点亮；10 块进度格每 70ms 点亮；`window.load` 后 560ms 起 `clip-path` 上收发，`is-done` 后移除。**2.2s 兜底**，CSS 另有 4s `failsafe` 动画 |
| 滚动 / 切页显形 | `IntersectionObserver` | 给 `.view h2 / .page-kicker / .card / .point-card / …` 加 `.sh-reveal` → 进入视口加 `.sh-in`（`steps(4)` 台阶 + 逐项 45ms 延迟）。`MutationObserver` 补上动态渲染的卡片；**2.4s 兜底**把当前页签未显形的清空 |
| 页签切换入场 | `.view.active` | `@keyframes sh-view-in`（`steps(4)` 上浮淡入 260ms） |
| 数字滚动 | `MutationObserver` | 监听 `#points-value / #hero-points / #stat-* / #prog-cur / #me-*`，数值变化时用 rAF 从旧值 tween 到新值（420ms） |
| 跑马灯 | CSS | 探索页 `.sh-ticker`，`@keyframes sh-marquee` 24s 线性，悬停暂停 |
| 发现卡 BOUNCE | CSS（`shadcn.css`） | 「发现」与「关注」频道里的本地用户打卡卡（`.feed-card.discover-card`，自己的「我的旅迹」卡不参与）入场 `@keyframes discover-bounce`：压扁 `scale(1,.78)` → 拉长 `scale(1.06,1.12)` → 回弹，`steps(8)` 0.5s，逐卡 `--bounce-i` 70ms 延迟；`prefers-reduced-motion: reduce` 时关闭 |
| 其它 | CSS | `sh-caret` 光标闪烁、`sh-skeleton` 条纹、`steps()` 悬停 |

**全部尊重 `prefers-reduced-motion: reduce`**：loader 直接收起、不做 reveal / tween、动画在 CSS 层也被关掉。

## 接入点

- `index.html`：`css/shadcn.css` 引用、两个字体 `preload`、`#sh-loader` 标记、
  顶栏主题切换按钮 `#btn-theme` / `#btn-theme-text`、`<head>` 内联主题脚本（样式表之前）、
  探索页 `.sh-ticker` 跑马灯、`js/pixel-icons.js` / `js/theme.js` / `js/ui-motion.js` 的 `<script>`（在 `app.js` 之前）。
- `css/shadcn.css`：`:root` 深色 token + `html[data-theme="light"]` 浅色覆盖（同一套变量名），
  `.theme-toggle` 按钮样式；不新增字面色。
- `sw.js`：`CACHE` 版本 `youjian-v10-pixel-font-20261226-otherworld`；资产清单含 `css/shadcn.css`、
  `js/theme.js`、`js/pixel-icons.js`、`js/ui-motion.js`、两个字体与全部 `assets/pixel/**/*.png` 像素素材。
- `tools/sync_android.mjs`：白名单含 `css/shadcn.css`、`js/ui-motion.js`、`js/pixel-icons.js`、`js/theme.js`
  （`assets/` 目录按递归走，字体与像素素材自动进 Android 镜像）。
- 无 JS 依赖新增 npm 包；`ui-motion.js` / `theme.js` 里关键步骤都 `try/catch`，任何一步失败都不影响主逻辑。

## 自测

```bash
node tools/check.cjs               # 全量：JS 语法 + test_core（含 test_theme / test_assets / test_wrapup / test_local_social）+ check_refs + check_css_tokens + test_generation + test_network
node tests/test_local_social.cjs   # 本地轻社交（本地用户 / 发现随机播放 / 无已收藏与示例）
node tools/check_refs.cjs          # html 引用 / sw 资产 / 重复 id
node tests/test_core.cjs           # 核心逻辑回归
node tests/test_generation.cjs
node tests/test_network.cjs
node tools/sync_android.mjs        # 同步 Android 镜像
```

浏览器里（`node tools/serve.mjs 8090` + `?demo=1`）应看到：
- **深色（默认 · 暗夜魔幻）**：深蓝→深紫夜空页面底、金色描边顶栏、切角卡片、暖橙高亮与像素星点、像素图标与插画、探索页跑马灯、切换页签时的上浮入场、数字滚动；首屏有一次「loading 又见」加载屏（带像素月牙）。
- **浅色（羊皮纸亮调）**：点顶栏主题按钮一键切换（按钮文字在「深色 / 浅色」间变化，`aria-pressed` 同步），米黄纸面底 + 墨绿描边 + 蜡封红高亮，地图瓦片同步调色；刷新后沿用上次选择，不闪另一个配色。5 个页签与各弹窗在两套主题下均无残留色。
- **旅迹（发现）**：「发现」随机播放 6 条本地用户打卡帖，只显示 tag / 描述 / 模拟心情、无照片；「换一批」重抽；卡片 BOUNCE 入场；无「已收藏」筛选与示例字样。

> 调试口：`?loaderhold=10`（秒，最大 30）可把加载屏多留一会儿，方便截图 / 录屏看它的斜向像素波。
