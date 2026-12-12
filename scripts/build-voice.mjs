// 生成预录语音：node scripts/build-voice.mjs（或 npm run voice），只能在 Mac 上运行。
// 按 js/voice-texts.js 列出的每一句话，用 macOS 自带的中文语音（婷婷）生成 assets/voice/<哈希>.m4a，
// 并写出清单 assets/voice/index.json（{ 哈希: 句子 }）。已经有的文件不重新生成。
//
// 换成真人录音：把录好的音频转成 m4a，按 index.json 里对应句子的哈希命名，直接覆盖同名文件即可。
// 注意：macOS 系统语音生成的音频按苹果许可只适合非商业用途；正式商用前请换成真人录音或有商用授权的语音。

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { voiceTexts, voiceKey } from '../js/voice-texts.js';

const root = new URL('../', import.meta.url).pathname;
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const texts = voiceTexts({
  exercises: read('config/exercises.json').exercises,
  copy: read('config/copy.json'),
  repsMax: read('config/plan.json').repsMax,
  planCopy: read('config/plan.json').copy,
});

const dir = join(root, 'assets/voice');
mkdirSync(dir, { recursive: true });
const voice = process.env.VOICE || 'Tingting';
const tmp = join(tmpdir(), `rehabgo-voice-${process.pid}.aiff`);
const index = {};
let made = 0;
for (const text of texts) {
  const k = voiceKey(text);
  index[k] = text;
  const out = join(dir, `${k}.m4a`);
  if (existsSync(out)) continue;
  execFileSync('say', ['-v', voice, '-o', tmp, text]);
  // 单声道 AAC 32 kbps：一句话约 10–20 KB，iPhone、安卓、微信都能播
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-c', '1', '-b', '32000', tmp, out]);
  made += 1;
}
if (existsSync(tmp)) rmSync(tmp);
writeFileSync(join(dir, 'index.json'), `${JSON.stringify(index, null, 1)}\n`);

// 配置里已经删掉的句子，对应的旧音频一并删掉
const keep = new Set(Object.keys(index).map((k) => `${k}.m4a`));
const stale = readdirSync(dir).filter((f) => f.endsWith('.m4a') && !keep.has(f));
stale.forEach((f) => rmSync(join(dir, f)));
console.log(`共 ${texts.length} 句，新生成 ${made} 句，删除过期 ${stale.length} 个`);
