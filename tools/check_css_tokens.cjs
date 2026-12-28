/* CSS 颜色 token 门：:root 之外不许出现字面色值（#hex / rgba(数字) / hsl(数字)）。
 * 约定见 css/shadcn.css 文件头与 docs/界面美化-shadcn.md（设计 token 单一入口）。
 * 历史遗留的 css/style.css 字面色值用 BASELINE 放行；新增超基线 → 失败。
 * 用法：node tools/check_css_tokens.cjs（check.cjs 会跑） */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const BASELINE = { 'css/style.css': 0, 'css/shadcn.css': 0 };
const COLOR = /#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\(\s*[\d.]+/g;

function mask(text) {
  return text.replace(/[^\n]/g, ' ');
}
function withoutComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, mask);
}
function withoutRootBlocks(css) {
  const out = css.split('');
  /* :root（深色默认）与 html[data-theme="light"]（浅色覆盖）是 token 入口；
     块内只放行自定义属性声明（--*）与 color-scheme，其余声明里的字面色照常检查。 */
  const re = /(?::root|html\[data-theme\s*=\s*["']?(?:light|dark)["']?\])\s*\{/g;
  const maskRange = (from, to) => {
    for (let j = from; j < to; j += 1) out[j] = css[j] === '\n' ? '\n' : ' ';
  };
  let m;
  while ((m = re.exec(css))) {
    const contentStart = m.index + m[0].length;
    let i = contentStart, depth = 1;
    while (i < css.length && depth > 0) {
      if (css[i] === '{') depth += 1;
      else if (css[i] === '}') depth -= 1;
      i += 1;
    }
    const contentEnd = i - 1; // 指向闭合 `}`，块内不嵌套规则
    maskRange(m.index, contentStart);
    maskRange(contentEnd, i);
    let declStart = contentStart;
    for (let j = contentStart; j <= contentEnd; j += 1) {
      if (css[j] === ';' || j === contentEnd) {
        const decl = css.slice(declStart, j);
        if (/^\s*(?:--[A-Za-z0-9_-]+|color-scheme)\s*:/.test(decl)) {
          maskRange(declStart, Math.min(j + 1, contentEnd));
        }
        declStart = j + 1;
      }
    }
    re.lastIndex = i;
  }
  return out.join('');
}
function lineOf(css, index) {
  return css.slice(0, index).split('\n').length;
}

let failed = 0;
const dir = path.join(ROOT, 'css');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.css')).sort();
for (const f of files) {
  const rel = 'css/' + f;
  const raw = fs.readFileSync(path.join(dir, f), 'utf8');
  const css = withoutRootBlocks(withoutComments(raw));
  const hits = [...css.matchAll(COLOR)];
  const baseline = BASELINE[rel] == null ? 0 : BASELINE[rel];
  if (hits.length > baseline) {
    failed += 1;
    console.log(`FAIL ${rel}: ${hits.length} 个字面色值 > 基线 ${baseline}`);
    for (const h of hits.slice(baseline, baseline + 20)) console.log(`  L${lineOf(css, h.index)}: ${h[0]}`);
  } else {
    console.log(`css tokens: ${rel} ${hits.length}/${baseline}`);
  }
}
if (failed) { console.log(`\ncheck_css_tokens FAILED: ${failed} file(s)`); process.exitCode = 1; }
else console.log('\ncheck_css_tokens OK');
