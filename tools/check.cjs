/* 统一检查入口：node tools/check.cjs [--fast]
 * 默认全量：JS 语法检查 → test_core → check_refs → check_css_tokens → test_generation → test_network → test_amap
 * --fast：JS 语法检查 → test_core → check_refs → check_css_tokens（pre-commit 用） */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const fast = process.argv.includes('--fast');
let failed = 0;

function run(label, args) {
  console.log(`\n== ${label} ==`);
  const r = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) { failed += 1; console.log(`FAILED ${label} (exit ${r.status})`); }
  else console.log(`OK ${label}`);
}

const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f);
for (const f of jsFiles.concat(['sw.js'])) run('node --check ' + f, ['--check', f]);

run('test_core', ['tests/test_core.cjs']);
run('check_refs', ['tools/check_refs.cjs']);
run('check_css_tokens', ['tools/check_css_tokens.cjs']);
if (!fast) {
  run('test_generation', ['tests/test_generation.cjs']);
  run('test_network', ['tests/test_network.cjs']);
  run('test_amap', ['tests/test_amap.cjs']);
}

if (failed) { console.log(`\nCHECK FAILED: ${failed} step(s)`); process.exitCode = 1; }
else console.log('\nCHECK OK' + (fast ? ' (--fast)' : ''));
