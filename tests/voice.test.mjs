import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { voiceTexts, voiceKey, voiceFile } from '../js/voice-texts.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const texts = voiceTexts({ exercises: read('config/exercises.json').exercises, copy: read('config/copy.json'), repsMax: read('config/plan.json').repsMax });

test('哈希固定：同一句话永远同一个文件名，8 位十六进制', () => {
  assert.equal(voiceKey('很好，保持住'), voiceKey('很好，保持住'));
  assert.match(voiceKey('很好，保持住'), /^[0-9a-f]{8}$/);
  assert.notEqual(voiceKey('第 1 次'), voiceKey('第 2 次'));
  assert.equal(voiceFile('第 1 次'), `assets/voice/${voiceKey('第 1 次')}.m4a`);
});

test('会说的话：{n} 展开到 repsMax，空提示不算，含停止和就医建议', () => {
  assert.ok(texts.includes('很好，完成第 1 次'));
  assert.ok(texts.includes(`很好，完成第 ${read('config/plan.json').repsMax} 次`));
  assert.ok(!texts.some((t) => t.includes('{n}') || !t));
  assert.ok(texts.includes(read('config/copy.json').stopMessage));
});

test('所有句子之间没有哈希冲突', () => {
  assert.equal(new Set(texts.map(voiceKey)).size, texts.length);
});

test('每一句会说的话都有预录音频，清单和配置一致（改了提示语请运行 npm run voice）', () => {
  const index = read('assets/voice/index.json');
  const missing = texts.filter((t) => index[voiceKey(t)] !== t || !existsSync(new URL(`../${voiceFile(t)}`, import.meta.url)));
  assert.deepEqual(missing, [], `这些句子没有预录音频，请在 Mac 上运行 npm run voice 重新生成：${missing.join(' / ')}`);
  assert.equal(Object.keys(index).length, texts.length, '清单里有配置中已经没有的句子，请运行 npm run voice 清理');
});
