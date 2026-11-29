// 把一句话（语音识别出来的文字）转成训练后感觉：green 不疼 / yellow 有点疼 / red 很疼 / null 没听懂。
// 纯函数模块，测试见 tests/pain-speech.test.mjs。
//
// 规则（按顺序把短语换成记号，最后取最严重的那个）：
//   0. “很不舒服、特别难受” → 很疼；
//   1. “不是很疼、不太疼、没那么疼、不舒服、难受” → 有点疼（先处理，免得被第 2 条当成“很疼”）
//   2. “很疼、非常疼、特别疼、太疼、好疼、疼死了、受不了” → 很疼
//   3. “不疼、没疼、没事、还好、没感觉” → 不疼
//   4. “有点疼、一点疼、有些疼”以及剩下单独的“疼” → 有点疼
// 一句话里同时有几种（例如“不疼，就是有点疼”），按最严重的算：安全侧宁可多报。
// 识别常把“疼”写成“痛”，或同音的“腾、藤”，先统一成“疼”。

const ORDER = { green: 0, yellow: 1, red: 2 };

const RULES = [
  ['red', /(很|非常|特别|太|好|超|真|挺)(不舒服|难受)/g],
  ['yellow', /(不是|没有|没|不)(很|太|怎么|那么|特别|非常|算)疼|不太舒服|不舒服|难受/g],
  ['red', /(很|非常|特别|太|好|超|超级|真|挺|蛮|巨|相当)疼|疼死|疼得(厉害|受不了|不行)|受不了|剧疼/g],
  ['green', /(不|没|没有|一点都不|一点也不|不怎么)疼|没事|还好|挺好|很好|没感觉|没什么感觉|正常|舒服/g],
  ['yellow', /(有点|一点|有些|有一点|稍微|轻微|微微)(儿)?疼|疼/g],
];

export function normalize(text) {
  return String(text || '')
    .replace(/[\s，。！？、,.!?…~～“”"'：:；;]/g, '')
    .replace(/[痛腾藤滕]/g, '疼');
}

export function parsePain(text) {
  let s = normalize(text);
  if (!s) return null;
  let best = null;
  for (const [level, re] of RULES) {
    s = s.replace(re, () => {
      if (best === null || ORDER[level] > ORDER[best]) best = level;
      return '·';
    });
  }
  return best;
}

// 识别结果通常带几个候选（alternatives）：按顺序找第一个能听懂的
export function parseAlternatives(list) {
  for (const t of list || []) {
    const r = parsePain(t);
    if (r) return r;
  }
  return null;
}
