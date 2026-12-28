/* 生成像素风占位 SVG(16x18 逻辑网格 → crispEdges 方块)。
   用法: node tools/gen_pixel_art.mjs
   像素块以字符绘制:'.'=背景(置于纸色底上),'#'=描边暗绿,C、D、E...='fills' 调色板色。
   每次运行会重写 assets/illustrations/*.svg。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '..', 'assets', 'illustrations');

const INK = '#365847';        // 描边/轮廓
const PAPER = '#F7F4E9';      // 纸色底

// 灵感来自低分辨率 Game Boy / 像素风。每图标用 '#' 描边 + 自定义 fills。
const SPECS = [
  { id: 'category-food',    title: '美食',    desc: '像素风味小屋与热汤面', fills: ['#E9C978', '#FFF9E9', '#79AB8E'], rows: [
    '................',
    '.....C......C...',
    '....C.C....C.C..',
    '....C.C....C.C..',
    '.....C......C...',
    '..#############.',
    '.#AAAAAAAAAAAA#.',
    '.#AAAAAAAAAAAA#.',
    '.#AAAAAAAAAAAA#.',
    '..#BBBBBBBBBB#..',
    '...#BBBBBBBB#...',
    '...#BBBBBBBB#...',
    '....########....',
    '.....######.....'
  ] },
  { id: 'category-scenic',  title: '景点',    desc: '像素远山与朝阳', fills: ['#AFCDB4', '#E9C978', '#DCECDF'], rows: [
    '................',
    '................',
    '..B.............',
    '..BB............',
    '..BB............',
    '................',
    '.......D........',
    '......DDD.......',
    '.....DDDDD......',
    '....DDDDDDD.....',
    '...DDDDDDDDD....',
    '..DDDDDDDDDDD...',
    '..DDDDDDDDDDD...',
    '..############..',
    '................'
  ] },
  { id: 'category-sport',   title: '运动',    desc: '像素足球', fills: ['#EAA58E', '#FFF9E9'], rows: [
    '................',
    '................',
    '....########....',
    '...#AAAAAAEA#...',
    '..#AAAAAAAAEB#..',
    '.#AAAAAAAAEEB#..',
    '.#AAEEEEAAAAA#..',
    '.#AAAEEAAABAA#..',
    '.#AAAAAAAAABA#..',
    '..#AAAAABBBA#...',
    '...#BAAAAAA#....',
    '....########....',
    '................'
  ] },
  { id: 'category-study',   title: '学习',    desc: '像素摊开的书', fills: ['#E9B8A4', '#FFF9E9'], rows: [
    '................',
    '................',
    '..############..',
    '.#AABBBBBBBBAA#.',
    '#AABBBBBBBBBBAA#',
    '#AABBBBBBBBBBAA#',
    '##BBBBBBBBBBBB##',
    '.#ABBBBBBBBBBA#.',
    '..#BBBBBBBBBB#..',
    '...##########...',
    '................'
  ] },
  { id: 'category-shopping',title: '购物',    desc: '像素购物袋', fills: ['#EAA58E', '#FFF9E9', '#E9C978'], rows: [
    '....#......#....',
    '...##.....##....',
    '...##.....##....',
    '....#.....#.....',
    '..###########...',
    '.#AAAAAAAAAAA#..',
    '.#AAAAAAAAAAA#..',
    '.#AA#AAAA#AAA#..',
    '.#AAAAAAAAAAA#..',
    '.#AAA#AAAA#AA#..',
    '.#AAAAAAAAAAA#..',
    '..###########...',
    '................'
  ] },
  { id: 'category-coffee',  title: '咖啡',    desc: '像素热咖啡', fills: ['#E29971', '#FFF9E9', '#DCECDF'], rows: [
    '................',
    '................',
    '.....C.........C',
    '.....CC.......C.',
    '.......CC.......',
    '................',
    '..BBBBBBBBBB....',
    '.#BBBBBBBBBB#EE.',
    '.#AAAAAAAAAA#.E.',
    '.#AAAAAAAAAA#.E.',
    '.#AAAAAAAAAA#...',
    '..AAAAAAAAAA....',
    '..############..',
    '...##########...',
    '................'
  ] },
  { id: 'category-culture', title: '文化',    desc: '像素博物馆门面', fills: ['#E9C978', '#FFF9E9'], rows: [
    '......###.......',
    '.....#####......',
    '....#######.....',
    '..###########...',
    '..#BBBBBBBBB#...',
    '..#A#B#A#B#A#...',
    '..#A#B#A#B#A#...',
    '..#A#####A#####..',
    '..############..',
    '..############..',
    '................'
  ] },
  { id: 'category-fun',     title: '娱乐',    desc: '像素气球与星星', fills: ['#EAA58E', '#E9C978'], rows: [
    '..........B....',
    '....#......B...',
    '.....#....B....',
    '......####.....',
    '.....######....',
    '....#AAAAAA#...',
    '....#AAAAAA#...',
    '.....#AAAA#....',
    '.....#AAAA#....',
    '......#..#.....',
    '......#..#.....',
    '......#..#.....',
    '................'
  ] },
  { id: 'category-transit', title: '交通',    desc: '像素城铁列车头', fills: ['#E9C978', '#DCECDF', '#EAA58E'], rows: [
    '..############..',
    '.#AAAAAAAAAAAA#.',
    '.#ABBBBBBBBABA#.',
    '.#ABBBBBBBBABA#.',
    '.#AAAAAAAAAAAA#.',
    '.#AA#AAAA#AADA#.',
    '.#AA#AAAA#AADA#.',
    '.#AAAAAAAAAAAA#.',
    '.#CCCCCCCCCCCC#.',
    '..############..',
    '....#......#....',
    '................'
  ] },
  { id: 'category-nature',  title: '自然',    desc: '像素绿树', fills: ['#79AB8E', '#E9C978'], rows: [
    '................',
    '.......D........',
    '......DDD.......',
    '.....DDDDD......',
    '....DDDDDDD.....',
    '....DDDDDDD.....',
    '...DDDDDDDDD....',
    '..DDDDDDDDDDD...',
    '..DDD##D##DDD...',
    '..DD#####DDD#...',
    '....##D.##D.....',
    '....B....B......',
    '................'
  ] },
  { id: 'category-checkin',title: '打卡',    desc: '像素地图图钉', fills: ['#EAA58E', '#FFF9E9'], rows: [
    '.....####.......',
    '....#AAAA#......',
    '...#AABBA#A#....',
    '...####BB#A#....',
    '...#AAAA#A##....',
    '....#AAA#A#.....',
    '....#AA#A#......',
    '.....#AA#.......',
    '......##........',
    '................'
  ] },
  { id: 'brand-pin',       title: '品牌徽标', desc: '像素又见图钉', fills: ['#E4572E', '#FFF9E9', '#2A9D8F'], rows: [
    '....######.......',
    '...##AAAA##......',
    '..#AAAAAAA#......',
    '.#AAAAAAAAA#.....',
    '.#AAAAAAAAA#.....',
    '.#AAABCCAAA#.....',
    '.#AABCCCCAA#.....',
    '.#AABCCCCAA#.....',
    '..#AABCCAA#......',
    '....#####........',
    '....#CC#.........',
    '....#CC#.........',
    '................'
  ] },
  { id: 'empty-map',       title: '空地图',   desc: '像素空地图面板', fills: ['#DCECDF', '#E9C978'], rows: [
    '................',
    '..##########....',
    '..#BBBBBBBB#....',
    '..#BBBBBBBB#....',
    '..#BBBBBBBB#....',
    '..#BBBBBBBB#....',
    '..#BBBBBBBB#....',
    '...#BBBBBB#.....',
    '..############..',
    '..############..',
    '................'
  ] },
  { id: 'empty-collection',title: '空藏品',   desc: '像素空收藏盒', fills: ['#E9C978', '#DCECDF'], rows: [
    '................',
    '..############..',
    '..#BBBBBBBBBB#..',
    '.#BBBBBBBBBBBB#.',
    '.#BBBBBBBBBBBBB#',
    '.#BBBBBBBBBBBBB#',
    '.#BBBBBBBBBBBBBB',
    '.#BBBBBBBBBBBBBB',
    '..#BBBBBBBBBBBB#',
    '..###############',
    '................'
  ] },
  { id: 'coin',             title: '积分金币', desc: '像素金币', fills: ['#F2B134', '#FFF3C9'], rows: [
    '.....####.......',
    '....#BBBB#......',
    '...#BCCAAB#.....',
    '..#BBCCCAAB#....',
    '..#BCCAAAAB#....',
    '..#BCAAAABB#....',
    '..#BAAAAABB#....',
    '..#BAAAABBB#....',
    '...#BAAABB#.....',
    '....#BBBB#......',
    '.....####.......',
    '................'
  ] }
];

function escapes(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function render(spec) {
  const S = 18; // 像素格边长
  const cells = [];
  let minR = Infinity, maxR = -1, minC = Infinity, maxC = -1;
  spec.rows.forEach((row, r) => {
    [...row].forEach((ch, c) => {
      if (ch === '.') return;
      minR = Math.min(minR, r); maxR = Math.max(maxR, r);
      minC = Math.min(minC, c); maxC = Math.max(maxC, c);
      cells.push([r, c, ch]);
    });
  });
  const w = (maxC - minC + 1) * S;
  const h = (maxR - minR + 1) * S;
  const x0 = Math.round((320 - w) / 2);
  const y0 = Math.round((240 - h) / 2);
  const colorFor = ch => ch === '#' ? INK : (spec.fills[(ch.charCodeAt(0) - 65) % spec.fills.length] || '#999');
  const rects = cells.map(([r, c, ch]) =>
    `<rect x="${x0 + (c - minC) * S}" y="${y0 + (r - minR) * S}" width="${S}" height="${S}" fill="${colorFor(ch)}"/>`
  ).join('\n    ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240" role="img" aria-labelledby="${spec.id}-t ${spec.id}-d" shape-rendering="crispEdges">
  <title id="${spec.id}-t">${escapes(spec.title)}</title>
  <desc id="${spec.id}-d">${escapes(spec.desc)} · 像素风占位素材</desc>
  <rect width="320" height="240" fill="${PAPER}"/>
  ${rects}
</svg>
`;
}

fs.mkdirSync(OUT, { recursive: true });
for (const s of SPECS) {
  const target = path.join(OUT, s.id + '.svg');
  fs.writeFileSync(target, render(s), 'utf8');
  console.log('wrote', target, '(' + s.rows.filter(r => /[^.]/.test(r)).length + ' rows)');
}