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
  const audios = [];
  class FakeAudio {
    constructor() { this.paused = true; this.ended = false; this.dataset = {}; audios.push(this); }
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
  return { voice, log, audios };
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

test('“慢一点”（级别 1）不打断正在播的“蹲太深”（级别 2）；反过来可以打断', async () => {
  const deep = '蹲太深了，浅一点';
  const slow = '慢一点';
  const { voice, log } = await voiceWithFakes({ clipKeys: [voiceKey(deep), voiceKey(slow)] });
  voice.speak(deep, { key: 'warn', minGapMs: 3000, urgent: 2 });
  voice.speak(slow, { key: 'too_fast', minGapMs: 4000, urgent: 1 });
  assert.deepEqual(log.filter((l) => l.startsWith('play')), [`play:assets/voice/${voiceKey(deep)}.m4a`]);
  voice.stopSpeaking();
  voice.speak(slow, { key: 'too_fast2', minGapMs: 0, urgent: 1 });
  voice.speak(deep, { key: 'warn2', minGapMs: 0, urgent: 2 });
  assert.equal(log.filter((l) => l.startsWith('play')).at(-1), `play:assets/voice/${voiceKey(deep)}.m4a`);
  voice.stopSpeaking();
});

test('被安全提醒挡住的动作提示（如“可以慢慢放下了”），安全提醒播完后补播；退出训练就不补', async () => {
  const deep = '蹲太深了，浅一点';
  const held = '很好，慢慢站起来';
  const { voice, log, audios } = await voiceWithFakes({ clipKeys: [voiceKey(deep), voiceKey(held)] });
  voice.speak(deep, { key: 'warn', minGapMs: 3000, urgent: 2 });
  voice.speak(held, { key: 'held', minGapMs: 0 });
  assert.ok(!log.includes(`play:assets/voice/${voiceKey(held)}.m4a`), '安全提醒播的时候不打断');
  audios[0].paused = true; audios[0].ended = true;
  audios[0].onended(); // 安全提醒播完
  assert.equal(log.at(-1), `play:assets/voice/${voiceKey(held)}.m4a`);

  voice.speak(deep, { key: 'warn3', minGapMs: 0, urgent: 2 });
  voice.speak(held, { key: 'held3', minGapMs: 0 });
  voice.stopSpeaking(); // 退出训练
  const before = log.length;
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(log.length, before);
});

test('朗读兜底选自然的普通话声音（婷婷），不选苹果设备上排在前面的 Eddy、Grandpa 等趣味声音', async () => {
  const { chooseVoice } = await import('../js/voice.js');
  const v = (name, lang) => ({ name, lang });
  const apple = [v('Eddy (Chinese (China mainland))', 'zh-CN'), v('Grandpa (Chinese (China mainland))', 'zh-CN'),
    v('Meijia', 'zh-TW'), v('Rocko (Chinese (China mainland))', 'zh-CN'), v('Tingting', 'zh-CN'), v('Samantha', 'en-US')];
  assert.equal(chooseVoice(apple).name, 'Tingting');
  assert.equal(chooseVoice([v('Eddy (Chinese (China mainland))', 'zh-CN'), v('Meijia', 'zh-TW')]).name, 'Meijia');
  assert.equal(chooseVoice([v('Google 普通话（中国大陆）', 'zh-CN'), v('Sinji', 'zh-HK')]).name, 'Google 普通话（中国大陆）');
  assert.equal(chooseVoice([v('Eddy (Chinese (China mainland))', 'zh-CN')]).name, 'Eddy (Chinese (China mainland))', '只有它时总比不出声好');
  assert.equal(chooseVoice([v('Samantha', 'en-US')]), null);
});
