## Agent skills

### Issue tracker

Issues and specs live as local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Triage uses the five default roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` at the repo root plus `docs/adr/`. See `docs/agents/domain.md`.

### 自动检查

改完跑 `node tools/check.cjs --fast`（JS 语法 + test_core + check_refs + check_css_tokens）；全量 `node tools/check.cjs`；`.githooks/pre-commit` 已启用。

### 界面 token

改 CSS 前读 `docs/界面美化-shadcn.md`；颜色只走 `css/shadcn.css` 的 `:root` token（`tools/check_css_tokens.cjs` 会拦新增字面色）。

### 临时产物

浏览器 profile、截图、像素搜图输出一律放 `.scratch/_tmp/`（已 `.gitignore`），不要落进 feature 目录。

### 子代理失败

OMP 子代理报 process failure / 无 closing message 时，先 `git log -1` 与 `git status` 确认它是否已经提交，再决定是否重跑——不要直接重做一遍。
