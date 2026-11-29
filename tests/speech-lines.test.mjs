// 播报文案测试：npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLines, allSpokenTexts, repKind } from '../js/speech-lines.js';
import { scoreVoice } from '../js/voice.js';

const json = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const voiceCfg = json('config/voice.json');
const copy = json('config/copy.json');
const exercises = json('config/exercises.json').exercises;
const repsMax = json('config/plan.json').repsMax;
const all = allSpokenTexts({ exercises, copy, voiceCfg, repsMax });

test('里程碑：做到一半、还剩三次；少于 6 次的组不加', () => {
  assert.equal(repKind(5, 10), 'half');
  assert.equal(repKind(7, 10), 'lastFew');
  assert.equal(repKind(4, 10), 'rep');
  assert.equal(repKind(2, 3), 'rep');
});

test('不连着说同一句', () => {
  const lines = createLines(voiceCfg, () => 0); // 随机数总是 0，也不能连着重复
  const a = lines.rep(1, 10, 'x');
  const b = lines.rep(2, 10, 'x');
  assert.notEqual(a.replace(/\d+/, ''), b.replace(/\d+/, ''));
});

test('没有 voice.json 时退回原句', () => {
  const lines = createLines({});
  assert.equal(lines.rep(3, 10, '很好，完成第 3 次'), '很好，完成第 3 次');
  assert.equal(lines.done('做完了'), '做完了');
  assert.match(lines.askPain('ankle'), /^脚踝/);
});

test('实际会播报的每一句都在录音清单里（录音和播报一字不差）', () => {
  for (let k = 0; k < 30; k++) {
    const lines = createLines(voiceCfg, Math.random);
    for (const target of [3, 10, repsMax]) for (let n = 1; n <= target; n++) assert.ok(all.has(lines.rep(n, target, '')), lines.rep(n, target, ''));
    assert.ok(all.has(lines.done('')));
    for (const j of ['knee', 'ankle']) assert.ok(all.has(lines.askPain(j)));
    for (const o of copy.painAfterOptions) {
      assert.ok(all.has(o.advice));
      if (o.level !== 'red') assert.ok(all.has(lines.confirm(o.level, o.label, o.advice)));
    }
  }
  for (const ex of exercises) for (const [k, v] of Object.entries(ex.prompts)) if (v && k !== 'rep') assert.ok(all.has(v), v);
});

test('播报文案不出现禁用词', () => {
  for (const t of all.keys()) assert.doesNotMatch(t, /治疗|治愈|康复效果|纠正|完全有效|绝对安全/, t);
});

test('录音清单（如果已生成）覆盖全部句子', () => {
  let m;
  try { m = json('assets/audio/manifest.json'); } catch (_) { return; }
  const missing = [...all.keys()].filter((t) => !m.files?.[t]);
  assert.deepEqual(missing, [], '文案改了要重新运行 scripts/build-audio.mjs');
});

test('挑系统声音：自然声音 > 普通中文声音 > 搞怪声音；非中文不选', () => {
  const natural = scoreVoice({ lang: 'zh-CN', name: 'Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)' });
  const google = scoreVoice({ lang: 'zh-CN', name: 'Google 普通话（中国大陆）' });
  const ting = scoreVoice({ lang: 'zh-CN', name: 'Tingting' });
  const plain = scoreVoice({ lang: 'zh-CN', name: 'Some Voice' });
  const silly = scoreVoice({ lang: 'zh-CN', name: 'Grandma (Chinese (China mainland))' });
  assert.ok(natural > google && google > ting && ting > plain && plain > silly);
  assert.equal(scoreVoice({ lang: 'en-US', name: 'Samantha' }), -1);
  assert.ok(scoreVoice({ lang: 'zh-CN', name: 'Tingting' }) > scoreVoice({ lang: 'zh-TW', name: 'Meijia' }));
});
