// 离线生成播报录音：把所有可能说的话（js/speech-lines.js 的 allSpokenTexts）生成成 mp3，放进 assets/audio/，
// 并写 assets/audio/manifest.json（句子 → 文件名）。网页运行时只播放这些静态文件，不调任何接口。
//
// 用法（详见 scripts/README.md）：
//   node scripts/build-audio.mjs --list                 只列出要生成的句子和字数
//   node scripts/build-audio.mjs kokoro <模型目录> <python>   用开源 Kokoro 在本机生成（默认，Apache-2.0）
//   MINIMAX_API_KEY=... node scripts/build-audio.mjs minimax 用 MiniMax 接口生成（备选，key 只放环境变量）
// 文件名 = 句子 + 声音设置的哈希：文案或音色不变就跳过，改了才重新生成；不再用到的旧文件会删掉。
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allSpokenTexts } from '../js/speech-lines.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const voiceCfg = json('config/voice.json');
const texts = allSpokenTexts({
  exercises: json('config/exercises.json').exercises,
  copy: json('config/copy.json'),
  voiceCfg,
  repsMax: json('config/plan.json').repsMax,
});

const [mode = '--list', ...args] = process.argv.slice(2);
if (mode === '--list') {
  let chars = 0;
  for (const [t, k] of texts) { chars += t.length; console.log(`${k}\t${t}`); }
  console.log(`共 ${texts.size} 句，${chars} 字`);
  process.exit(0);
}

const outDir = join(root, 'assets/audio');
mkdirSync(outDir, { recursive: true });
const tts = voiceCfg.tts;
const audioCfg = tts.audio || { sample_rate: 24000, bitrate: '48k' };
const settings = mode === 'kokoro' ? { p: 'kokoro', sid: tts.kokoro.sid, speed: tts.kokoro.speed } : { p: 'minimax', ...tts.minimax };
const fileOf = (text, kind) => `${createHash('sha1').update(JSON.stringify([text, kind, settings, audioCfg])).digest('hex').slice(0, 12)}.mp3`;

const todo = [];
const files = {};
for (const [text, kind] of texts) {
  const f = fileOf(text, kind);
  files[text] = f;
  if (!existsSync(join(outDir, f))) todo.push({ text, kind, file: f });
}
console.log(`共 ${texts.size} 句，需要新生成 ${todo.length} 句`);

if (todo.length && mode === 'kokoro') {
  const [modelDir, python = 'python3'] = args;
  if (!modelDir) { console.error('请给出 Kokoro 模型目录，见 scripts/README.md'); process.exit(1); }
  const jobs = join(outDir, '.jobs.json');
  writeFileSync(jobs, JSON.stringify(todo.map((j) => ({ ...j, speed: tts.kokoro.speed[j.kind] ?? tts.kokoro.speed.default }))));
  execFileSync(python, [join(root, 'scripts/tts_kokoro.py'), modelDir, jobs, outDir, String(tts.kokoro.sid), String(audioCfg.sample_rate), audioCfg.bitrate], { stdio: 'inherit' });
  unlinkSync(jobs);
} else if (todo.length && mode === 'minimax') {
  const key = process.env.MINIMAX_API_KEY;
  if (!key) { console.error('缺少环境变量 MINIMAX_API_KEY'); process.exit(1); }
  const base = process.env.MINIMAX_BASE || 'https://api.minimax.cn';
  const m = tts.minimax;
  for (const j of todo) {
    const res = await fetch(`${base}/v1/t2a_v2`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: m.model, text: j.text, stream: false, language_boost: 'Chinese',
        voice_setting: { voice_id: m.voice_id, speed: m.speed, vol: m.vol, pitch: m.pitch, emotion: m.emotion[j.kind] ?? m.emotion.default },
        audio_setting: { sample_rate: audioCfg.sample_rate, bitrate: 64000, format: 'mp3', channel: 1 },
      }),
    });
    const body = await res.json();
    if (body.base_resp?.status_code !== 0) { console.error(j.text, body.base_resp); process.exit(1); }
    writeFileSync(join(outDir, j.file), Buffer.from(body.data.audio, 'hex'));
    console.log('✓', j.text);
  }
} else if (todo.length) {
  console.error(`不认识的方式：${mode}`); process.exit(1);
}

// 删掉不再用到的旧录音，写清单
const keep = new Set(Object.values(files));
for (const f of readdirSync(outDir)) if (f.endsWith('.mp3') && !keep.has(f)) unlinkSync(join(outDir, f));
const meta = mode === 'kokoro' ? { engine: tts.kokoro.model, license: tts.kokoro.license, sid: tts.kokoro.sid } : { engine: `MiniMax ${tts.minimax.model}`, voice: tts.minimax.voice_id };
writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify({ generated: new Date().toISOString().slice(0, 10), ...meta, files }, null, 1)}\n`);
console.log(`写好 assets/audio/manifest.json（${keep.size} 句）`);
