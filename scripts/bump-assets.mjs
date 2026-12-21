// 发布前运行：npm run bump
// Cloudflare 给 css/js 的缓存是 4 小时，不换地址的话，4 小时内来过的人会拿到“新页面 + 旧脚本”，页面会坏。
// 这个脚本把 index.html 里样式、脚本和导入映射（importmap）的 ?v= 统一换成当前时间，并把 js/ 下所有模块都列进映射。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const v = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const modules = readdirSync('js').filter((f) => f.endsWith('.js')).sort();
const map = { imports: Object.fromEntries(modules.map((f) => [`./js/${f}`, `./js/${f}?v=${v}`])) };
const block = `<script type="importmap" id="asset-map">\n${JSON.stringify(map, null, 2)}\n  </script>`;

let html = readFileSync('index.html', 'utf8');
html = html.replace(/href="css\/style\.css(\?v=\w+)?"/, `href="css/style.css?v=${v}"`);
html = html.replace(/src="js\/app\.js(\?v=\w+)?"/, `src="js/app.js?v=${v}"`);
if (html.includes('id="asset-map"')) {
  html = html.replace(/<script type="importmap" id="asset-map">[\s\S]*?<\/script>/, block);
} else {
  html = html.replace(/(\s*)<link rel="stylesheet" href="css\/style\.css/, `$1${block}$1<link rel="stylesheet" href="css/style.css`);
}
writeFileSync('index.html', html);
console.log(`资源版本 ${v}，${modules.length} 个模块`);
