# 双主题切换 + 全站像素素材重制

2026-12-26 的用户需求：把现有「暗夜魔幻」标记为**深色**，新增**羊皮纸亮调**（米黄纸面 + 墨绿 / 蜡封红）**浅色**主题，并加主题切换 UI 一键切换两种风格；同时把全站所有 emoji 素材与 SVG 素材用 `pixel-search-zh` 选、`Pixel-Art-Lighter-v3.6.1` 调的像素图重做。它取代 ADR-0003 的「单一主题、不做主题切换」。

## Considered Options

- 单一主题（上一轮决定）：被用户否决。
- 双主题 + 手动切换 + localStorage 记忆（**采纳**）。
- 跟随 `prefers-color-scheme` 自动切换：不做，用户要手动一键。
- emoji 保留、只换 SVG：被用户否决（要全换）。

## Consequences

- 全部颜色走 `css/shadcn.css` 的 `:root` / `[data-theme="light"]` token；`check_css_tokens` 基线降 0。
- 状态仍 version 7；主题选择只存 localStorage（`youjian_theme`），不进 state。
- 新素材经 pixel-search-zh + Pixel-Art-Lighter，进 sw.js 离线缓存；版本 V1.1.0。
