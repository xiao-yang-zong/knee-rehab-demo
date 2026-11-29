// 语音回答疼痛的解析测试：npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePain, parseAlternatives } from '../js/pain-speech.js';

const cases = {
  green: ['不疼', '不痛', '不疼。', '一点都不疼', '没事', '还好', '没感觉', '不腾', '挺好的'],
  yellow: ['有点疼', '有点痛', '疼', '有一点疼', '稍微有点疼', '不是很疼', '不太疼', '没那么疼', '不舒服', '还好，就是有点疼', '不疼，有点疼'],
  red: ['很疼', '非常疼', '非常痛', '特别疼', '太疼了', '好疼啊', '疼死了', '受不了', '很不舒服', '有点疼，不对，很疼'],
};

for (const [level, list] of Object.entries(cases)) {
  test(`识别为 ${level}：${list.join(' / ')}`, () => {
    for (const t of list) assert.equal(parsePain(t), level, `“${t}”`);
  });
}

test('听不懂的话返回 null，不乱猜', () => {
  for (const t of ['', '下一个', '你好', '嗯', null, undefined]) assert.equal(parsePain(t), null, `“${t}”`);
});

test('候选里按顺序取第一个能听懂的', () => {
  assert.equal(parseAlternatives(['你好', '很疼', '不疼']), 'red');
  assert.equal(parseAlternatives(['嗯嗯']), null);
  assert.equal(parseAlternatives(undefined), null);
});
