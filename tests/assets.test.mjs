// 守卫：index.html 里样式、入口脚本、importmap 的版本号必须一致，且 js/ 下每个模块都在 importmap 里。
// 否则 Cloudflare 4 小时缓存会让老访客拿到“新页面 + 旧脚本”。修法：运行 npm run bump。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');

test('样式、入口脚本、importmap 版本号一致', () => {
  const css = html.match(/href="css\/style\.css\?v=(\w+)"/)?.[1];
  const app = html.match(/src="js\/app\.js\?v=(\w+)"/)?.[1];
  assert.ok(css && app, '样式或入口脚本缺少 ?v=，请运行 npm run bump');
  assert.equal(css, app, '版本号不一致，请运行 npm run bump');
  const map = JSON.parse(html.match(/<script type="importmap" id="asset-map">([\s\S]*?)<\/script>/)?.[1] || '{}');
  for (const [k, val] of Object.entries(map.imports || {})) assert.equal(val, `${k}?v=${css}`, `${k} 版本号不一致，请运行 npm run bump`);
});

test('js/ 下每个模块都在 importmap 里', () => {
  const map = JSON.parse(html.match(/<script type="importmap" id="asset-map">([\s\S]*?)<\/script>/)?.[1] || '{}');
  for (const f of readdirSync('js').filter((x) => x.endsWith('.js'))) {
    assert.ok(map.imports?.[`./js/${f}`], `js/${f} 不在 importmap 里，请运行 npm run bump`);
  }
});
