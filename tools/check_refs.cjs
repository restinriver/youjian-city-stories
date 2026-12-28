/* 引用一致性检查：node tools/check_refs.cjs（有缺失/重复时退出码 1，供 check.cjs / pre-commit 用） */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const rel = p => path.relative(ROOT, p).replace(/\\/g, '/');
let errors = 0;
const fail = msg => { errors += 1; console.log('FAIL', msg); };

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1])
  .filter(r => !r.startsWith('http') && !r.startsWith('#'));
const missing = refs.filter(r => !fs.existsSync(path.join(ROOT, r)));
console.log('html refs:', refs.length, 'missing:', missing);
missing.forEach(r => fail('html ref missing: ' + r));

const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const srefs = [...sw.matchAll(/'\.\/([^']*)'/g)].map(m => m[1]).filter(Boolean);
const swMissing = srefs.filter(r => r && !fs.existsSync(path.join(ROOT, r)));
console.log('sw assets:', srefs.length, 'missing:', swMissing);
swMissing.forEach(r => fail('sw asset missing: ' + r));

for (const f of ['js/app.js', 'js/map.js', 'js/storage.js', 'js/geo.js', 'js/rewards.js', 'js/art.js', 'js/poi.js', 'sw.js']) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const bad of ['seedDemoPoints', 'bottomright', 'WatchStop']) {
    if (src.includes(bad)) fail('LEFT ' + bad + ' in ' + f);
  }
}
const ids = [...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
const dup = ids.filter((v, i) => ids.indexOf(v) !== i);
console.log('duplicate ids:', dup);
dup.forEach(id => fail('duplicate id: ' + id));

// Markdown 站内相对链接也必须存在。
const mdFiles = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else if (e.name.endsWith('.md')) mdFiles.push(p);
  }
})(ROOT);
let mdLinks = 0;
const mdMissing = [];
for (const file of mdFiles) {
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    let target = m[1].trim().replace(/^<|>$/g, '');
    if (!target || /^(https?:|mailto:|#)/i.test(target)) continue;
    target = target.split('#')[0];
    if (!target) continue;
    mdLinks += 1;
    if (!fs.existsSync(path.resolve(path.dirname(file), target))) mdMissing.push(rel(file) + ' -> ' + target);
  }
}
console.log('md links:', mdLinks, 'missing:', mdMissing.length);
mdMissing.forEach(x => fail('md link missing: ' + x));

// 新增 tests/test_*.cjs 必须被 test_core 接上（否则加了测试也永远不会跑）。
const testsDir = path.join(ROOT, 'tests');
const coreSrc = fs.readFileSync(path.join(testsDir, 'test_core.cjs'), 'utf8');
const separate = new Set(['test_core.cjs', 'test_generation.cjs', 'test_network.cjs', 'test_amap.cjs']);
const unwired = fs.readdirSync(testsDir).filter(f => /^test_.*\.cjs$/.test(f) && !separate.has(f) && !coreSrc.includes(f));
console.log('test files wired:', fs.readdirSync(testsDir).filter(f => /^test_.*\.cjs$/.test(f)).length - separate.size, 'unwired:', unwired);
unwired.forEach(f => fail('test not wired into test_core: ' + f));

// index.html 引用的本地 js/css 必须都在 Android sync 白名单里，否则 APK 会少文件白屏。
const syncSrc = fs.readFileSync(path.join(ROOT, 'tools', 'sync_android.mjs'), 'utf8');
const localWebAssets = [...new Set([...html.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map(m => m[1]))];
const notInSync = localWebAssets.filter(p => !syncSrc.includes("'" + p + "'"));
console.log('android sync assets:', localWebAssets.length, 'missing:', notInSync);
notInSync.forEach(p => fail('not in tools/sync_android.mjs ASSETS: ' + p));

if (errors) { console.log(`\ncheck_refs FAILED: ${errors} problem(s)`); process.exitCode = 1; }
else console.log('\ncheck_refs OK');
