import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { voiceTexts, voiceKey, voiceFile } from '../js/voice-texts.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const texts = voiceTexts({ exercises: read('config/exercises.json').exercises, copy: read('config/copy.json'), repsMax: read('config/plan.json').repsMax, planCopy: read('config/plan.json').copy });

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

test('医嘱角度上限的提醒（plan.json 的 guardWarn，运行时才加进动作）也有预录音频', () => {
  assert.ok(texts.includes(read('config/plan.json').copy.guardWarn));
});

// 用假的 Audio 和朗读功能测播放逻辑（node 里没有浏览器）
async function voiceWithFakes({ clipKeys = [] } = {}) {
  const log = [];
  class FakeAudio {
    constructor() { this.paused = true; this.ended = false; this.dataset = {}; }
    setAttribute() {}
    play() { this.paused = false; log.push(`play:${this.src}`); return Promise.resolve(); }
    pause() { if (!this.paused) log.push('pause'); this.paused = true; }
  }
  const synth = {
    speaking: false,
    speak(u) { this.speaking = true; log.push(`tts:${u.text}`); },
    cancel() { this.speaking = false; },
    getVoices: () => [],
  };
  globalThis.window = { speechSynthesis: synth };
  globalThis.Audio = FakeAudio;
  globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  globalThis.fetch = async () => new Response(JSON.stringify(Object.fromEntries(clipKeys.map((k) => [k, k]))));
  const voice = await import(`../js/voice.js?fake=${Math.random()}`);
  await voice.loadClips();
  return { voice, log };
}

test('安全提醒（urgent）播的时候，普通提示不打断；同一句安全提醒仍按间隔不重复', async () => {
  const warn = '蹲太深了，浅一点';
  const { voice, log } = await voiceWithFakes({ clipKeys: [voiceKey(warn), voiceKey('第 1 次')] });
  voice.speak(warn, { key: 'warn', minGapMs: 3000, urgent: true });
  voice.speak('第 1 次', { key: 'rep', minGapMs: 0 });
  voice.speak(warn, { key: 'warn', minGapMs: 3000, urgent: true });
  assert.deepEqual(log.filter((l) => l.startsWith('play')), [`play:assets/voice/${voiceKey(warn)}.m4a`]);
});

test('没有录音、改用朗读时，先停掉正在放的录音，不会两个声音叠在一起', async () => {
  const { voice, log } = await voiceWithFakes({ clipKeys: [voiceKey('准备好')] });
  voice.speak('准备好', { minGapMs: 0 });
  voice.speak('这句没有录音', { minGapMs: 0, force: true });
  assert.deepEqual(log, [`play:assets/voice/${voiceKey('准备好')}.m4a`, 'pause', 'tts:这句没有录音']);
});
