import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { modelFiles, totalBytes, progressText } from '../js/modelcache.js';

test('模型文件清单和 vendor 里的真实文件一致（大小用来算下载进度）', () => {
  for (const simd of [true, false]) {
    for (const f of modelFiles(simd)) {
      const real = statSync(new URL(`../vendor/mediapipe/pose/${f.name}`, import.meta.url)).size;
      assert.equal(f.size, real, `${f.name} 的大小变了，请更新 js/modelcache.js 里的表，并把 MODEL_CACHE 的版本号加 1`);
    }
  }
});

test('SIMD 和非 SIMD 各用自己那套 wasm，总量约 15 MB', () => {
  assert.ok(modelFiles(true).some((f) => f.name === 'pose_solution_simd_wasm_bin.wasm'));
  assert.ok(modelFiles(false).some((f) => f.name === 'pose_solution_wasm_bin.wasm'));
  assert.ok(Math.abs(totalBytes(modelFiles(true)) / 1048576 - 15) < 1);
});

test('进度文字：没下完最多 99%，下完 100%', () => {
  const tpl = '{p}% / {mb} MB';
  assert.equal(progressText(tpl, 0, 1048576 * 15), '0% / 15.0 MB');
  assert.equal(progressText(tpl, 1048576 * 14.99, 1048576 * 15), '99% / 15.0 MB');
  assert.equal(progressText(tpl, 1048576 * 15, 1048576 * 15), '100% / 15.0 MB');
  assert.equal(progressText(tpl, 5, 0), '0% / 0.0 MB');
});

test('下载卡住（一直收不到数据）时及时放弃，报 ModelStall；之后可以重试成功', async () => {
  const { prepareModel, onModelProgress } = await import('../js/modelcache.js');
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (url, opt) => Promise.resolve(new Response(new ReadableStream({
      start(c) { opt?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))); },
    })));
    await assert.rejects(prepareModel({ base: 'x/', stallMs: 50 }), { name: 'ModelStall' });

    const { modelFiles } = await import('../js/modelcache.js');
    const sizeOf = (url) => modelFiles().find((f) => url.endsWith(f.name)).size;
    globalThis.fetch = (url) => Promise.resolve(new Response(new Uint8Array(sizeOf(url))));
    let last;
    const off = onModelProgress((s) => { last = s; });
    const urls = await prepareModel({ base: 'x/', stallMs: 50 });
    off();
    assert.ok([...urls.values()].every((u) => u.startsWith('blob:')));
    assert.ok(last.done);
    assert.equal(last.loaded, last.total);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('拿到网页（Wi-Fi 登录页）或大小不对的文件：算失败，不当成模型', async () => {
  const { clearModelCache, prepareModel } = await import('../js/modelcache.js');
  const realFetch = globalThis.fetch;
  try {
    await clearModelCache();
    globalThis.fetch = () => Promise.resolve(new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }));
    await assert.rejects(prepareModel({ base: 'y/' }), /html/);
    globalThis.fetch = () => Promise.resolve(new Response(new Uint8Array(3)));
    await assert.rejects(prepareModel({ base: 'z/' }), /size/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('下载失败时释放这次已经生成的 blob 地址；清缓存时释放上一次的地址（不占手机内存）', async () => {
  const { clearModelCache, prepareModel, modelFiles } = await import('../js/modelcache.js');
  const realFetch = globalThis.fetch;
  const realRevoke = URL.revokeObjectURL;
  const revoked = [];
  URL.revokeObjectURL = (u) => { revoked.push(u); realRevoke(u); };
  try {
    await clearModelCache();
    const files = modelFiles();
    const sizeOf = (url) => files.find((f) => url.endsWith(f.name)).size;
    const bad = files[files.length - 1].name;
    // 最后一个文件稍后才失败：前面的文件已经生成了地址
    globalThis.fetch = (url) => (url.endsWith(bad)
      ? new Promise((_, rej) => setTimeout(() => rej(new Error('net')), 30))
      : Promise.resolve(new Response(new Uint8Array(sizeOf(url)))));
    revoked.length = 0;
    await assert.rejects(prepareModel({ base: 'r/' }), /net/);
    assert.equal(revoked.length, files.length - 1);

    globalThis.fetch = (url) => Promise.resolve(new Response(new Uint8Array(sizeOf(url))));
    const urls = await prepareModel({ base: 'r/' });
    revoked.length = 0;
    await clearModelCache();
    assert.deepEqual(revoked.sort(), [...urls.values()].sort());
  } finally {
    globalThis.fetch = realFetch;
    URL.revokeObjectURL = realRevoke;
  }
});
