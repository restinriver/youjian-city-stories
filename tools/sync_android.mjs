/* 把网页资产同步进 Android 工程（allowlist）。
 * 用法：node tools/sync_android.mjs [目标目录(默认 android/app/src/main/assets/www)]
 * 只复制运行所需白名单，不复制测试、截图、node_modules 或 .git。 */
import { cpSync, copyFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const destRoot = resolve(process.argv[2] || join(root, 'android', 'app', 'src', 'main', 'assets', 'www'));

// 页面入口 → 'index.html'；其余为相对路径原样映射
const ASSETS = [
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'css/shadcn.css',
  'js/background.js', 'js/app.js', 'js/art.js', 'js/cloud.js',
  'js/community.js', 'js/geo.js', 'js/map-amap.js', 'js/map.js', 'js/media.js', 'js/poi.js',
  'js/pixel-icons.js', 'js/point-editor.js', 'js/rewards.js', 'js/storage.js', 'js/theme.js', 'js/ui-motion.js',
];

if (existsSync(destRoot)) rmSync(destRoot, { recursive: true, force: true });
mkdirSync(destRoot, { recursive: true });

let copied = 0;
for (const rel of ASSETS) {
  const from = join(root, rel);
  if (!existsSync(from)) throw new Error('缺少网页资产：' + rel);
  const to = join(destRoot, rel);
  mkdirSync(resolve(to, '..'), { recursive: true });
  copyFileSync(from, to);
  copied++;
}

const ASSET_DIRS = ['assets'];
for (const dir of ASSET_DIRS) {
  if (!existsSync(join(root, dir))) continue;
  const walk = (src, rel) => {
    for (const entry of readdirSync(src)) {
      const s = join(src, entry), r = rel ? rel + '/' + entry : entry;
      const st = statSync(s);
      if (st.isDirectory()) walk(s, r);
      else {
        const to = join(destRoot, dir, r);
        mkdirSync(resolve(to, '..'), { recursive: true });
        copyFileSync(s, to);
        copied++;
      }
    }
  };
  walk(join(root, dir), '');
}

// Android WebView 使用 appassets 域名，service worker 没有意义，不复制 sw.js。
console.log(`已同步 ${copied} 个文件到 ${relative(root, destRoot) || destRoot}`);
console.log('Android 构建时会与 index.html 一起打包进 APK；若改了网页需重跑本脚本。');
