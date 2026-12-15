// 识别模型本地缓存：约 15 MB 的模型文件第一次下载后存进浏览器的 Cache Storage，
// 以后打开直接从手机本地读，不再走网络；下载时报告进度，网络卡住时能及时提示，而不是一直转圈。
//
// 为什么不用 Service Worker：Cloudflare 只发布 index.html css js config assets vendor 这几个目录，
// 网站根目录放不了 sw.js。这里改为页面自己存、自己取：把缓存里的文件变成 blob: 地址，交给 MediaPipe 的 locateFile。
//
// 文件内容永远不变（vendor 里的模型版本固定），所以缓存名带版本号；以后换模型时把 v1 改成 v2，旧缓存会被删掉。

export const MODEL_CACHE = 'rehabgo-model-v1';

// size：字节数，只用来算下载进度（服务器没给 content-length 时用）
const COMMON = [
  { name: 'pose_solution_packed_assets_loader.js', size: 8002, type: 'text/javascript' },
  { name: 'pose_solution_packed_assets.data', size: 2962288, type: 'application/octet-stream' },
  { name: 'pose_landmark_full.tflite', size: 6440512, type: 'application/octet-stream' },
  { name: 'pose_web.binarypb', size: 1007, type: 'application/octet-stream' },
];
const SIMD = [
  { name: 'pose_solution_simd_wasm_bin.js', size: 276478, type: 'text/javascript' },
  { name: 'pose_solution_simd_wasm_bin.wasm', size: 6104372, type: 'application/wasm' },
];
const NO_SIMD = [
  { name: 'pose_solution_wasm_bin.js', size: 276473, type: 'text/javascript' },
  { name: 'pose_solution_wasm_bin.wasm', size: 5994571, type: 'application/wasm' },
];

// 和 MediaPipe 自己判断用哪套 wasm 的方法一样（vendor/mediapipe/pose/pose.js 里的同一段字节）。
// 老 iPhone（iOS 16.4 以前）不支持 SIMD，会用另一套文件。
export function supportsSimd() {
  try {
    return typeof WebAssembly === 'object'
      && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 9, 1, 7, 0, 65, 0, 253, 15, 26, 11]));
  } catch (_) { return false; }
}

export function modelFiles(simd = supportsSimd()) {
  return [...COMMON, ...(simd ? SIMD : NO_SIMD)];
}

export function totalBytes(files) {
  return files.reduce((s, f) => s + f.size, 0);
}

// 下载进度的文字：百分比取整、最多显示 99%（全部完成才算 100），MB 保留一位小数
export function progressText(template, loaded, total) {
  const p = total > 0 ? Math.min(Math.floor((loaded / total) * 100), loaded >= total ? 100 : 99) : 0;
  const mb = (total / 1048576).toFixed(1);
  return template.replace('{p}', String(p)).replace('{mb}', mb);
}

async function openCache() {
  try { return typeof caches === 'object' ? await caches.open(MODEL_CACHE) : null; } catch (_) { return null; }
}

// 删掉旧版本的模型缓存（名字以 rehabgo-model- 开头、但不是当前版本的）
async function dropOldCaches() {
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('rehabgo-model-') && k !== MODEL_CACHE).map((k) => caches.delete(k)));
  } catch (_) { /* ignore */ }
}

// 边下载边报告进度；stallMs 内一个字节都没收到就放弃（网络卡死），抛出 name = 'ModelStall' 的错误
// group：同一次准备共用的 AbortController，任何一个文件失败就取消全部，重试时不会和旧下载抢网速
async function download(url, onBytes, stallMs, group) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const abortAll = () => ctrl?.abort();
  group?.signal.addEventListener('abort', abortAll);
  let timer = null;
  let stalled = false;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { stalled = true; ctrl?.abort(); }, stallMs);
  };
  arm();
  try {
    const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // 连上了需要登录的 Wi-Fi、或者文件不存在时，服务器可能返回一个网页（HTTP 200），不能当成模型存起来
    if (/text\/html/i.test(res.headers.get('content-type') || '')) throw new Error('got html instead of model file');
    if (!res.body?.getReader) { // 很老的浏览器：不能边下边数，下完一次性报告
      const buf = await res.arrayBuffer();
      onBytes(buf.byteLength);
      return buf;
    }
    const reader = res.body.getReader();
    const chunks = [];
    for (;;) {
      arm();
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      onBytes(value.byteLength);
    }
    return new Blob(chunks);
  } catch (err) {
    if (stalled) { const e = new Error('model download stalled'); e.name = 'ModelStall'; throw e; }
    throw err;
  } finally {
    clearTimeout(timer);
    group?.signal.removeEventListener('abort', abortAll);
  }
}

let job = null;             // 正在进行或已经完成的那一次准备（整个页面只做一次）
let generation = 0;         // 第几次准备；失败后重试时，旧的那次不再改进度
let clearing = null;        // 正在清缓存：新的准备要等它清完，免得刚存进去的文件又被删掉
let lastUrls = null;        // 上一次准备好的 blob: 地址；清缓存重下时释放，免得占着手机内存
const listeners = new Set();
const state = { loaded: 0, total: 0, done: false, fromCache: true, error: null };

function emit() { listeners.forEach((fn) => { try { fn({ ...state }); } catch (_) { /* ignore */ } }); }

// 订阅进度：立刻收到一次当前进度，之后每有变化收到一次；返回取消订阅的函数
export function onModelProgress(fn) {
  listeners.add(fn);
  fn({ ...state });
  return () => listeners.delete(fn);
}

// 准备好全部模型文件：缓存里有就直接取，没有就下载并存起来。
// 返回 Map(文件名 → blob: 地址)，传给 createPoseTracker 的 locateFile；拿不到的文件不在 Map 里，会按原地址走网络。
// 失败（下载卡死、网络错误）时这次的 job 作废，下一次调用会重新开始（已经存进缓存的文件不用重下）。
export function prepareModel({ base, stallMs = 20000 } = {}) {
  if (job) return job;
  const files = modelFiles();
  const gen = ++generation;
  const group = typeof AbortController === 'function' ? new AbortController() : null;
  const mine = () => gen === generation;
  state.loaded = 0; state.total = totalBytes(files); state.done = false; state.fromCache = true; state.error = null;
  emit();
  job = (async () => {
    if (clearing) await clearing;
    const cache = await openCache();
    dropOldCaches();
    const urls = new Map();
    const revokeAll = () => urls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (_) { /* ignore */ } });
    await Promise.all(files.map(async (f) => {
      const url = base + f.name;
      let blob = null;
      if (cache) {
        try { const hit = await cache.match(url); if (hit) blob = await hit.blob(); } catch (_) { blob = null; }
        if (blob && blob.size !== f.size) blob = null; // 缓存里的文件不完整：重新下载
      }
      if (blob) {
        if (mine()) { state.loaded += f.size; emit(); }
      } else {
        if (mine()) state.fromCache = false;
        const data = await download(url, (n) => { if (mine()) { state.loaded += n; emit(); } }, stallMs, group);
        blob = data instanceof Blob ? data : new Blob([data]);
        // 大小不对（下载不完整，或者拿到的不是模型文件）：不存进缓存，这次算失败，下次重新下载
        if (blob.size !== f.size) throw new Error(`${f.name} size ${blob.size} != ${f.size}`);
        if (cache) {
          try { await cache.put(url, new Response(blob, { headers: { 'content-type': f.type } })); } catch (_) { /* 存储空间不够等：下次再下 */ }
        }
      }
      if (group?.signal.aborted) return; // 别的文件已经失败：不再生成用不上的地址
      urls.set(f.name, URL.createObjectURL(new Blob([blob], { type: f.type })));
    })).catch((err) => { group?.abort(); revokeAll(); throw err; }); // 失败：这次已经做好的地址用不上了，释放
    if (mine()) { state.done = true; emit(); }
    lastUrls = urls;
    return urls;
  })();
  job.catch((err) => { if (mine()) { state.error = err; job = null; emit(); } });
  return job;
}

// 模型启动失败时调用：清掉本机缓存的模型文件，下次重新下载（万一存进去的文件是坏的，不会一直打不开）
// 调用前要先关掉正在用这些文件的识别（app.js 里先 endSession 再清）。
export function clearModelCache() {
  lastUrls?.forEach((u) => { try { URL.revokeObjectURL(u); } catch (_) { /* ignore */ } });
  lastUrls = null;
  job = null;
  generation += 1;
  clearing = (async () => {
    try { if (typeof caches === 'object') await caches.delete(MODEL_CACHE); } catch (_) { /* ignore */ }
  })().finally(() => { clearing = null; });
  return clearing;
}
