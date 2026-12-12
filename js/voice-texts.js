// 预录语音：列出 App 会说的每一句话，并给每句话一个固定的文件名。
// scripts/build-voice.mjs 按这个列表生成音频；tests/voice.test.mjs 检查每句话都有音频，
// 改了配置里的提示语却忘了重新生成，测试会报错并提示运行 npm run voice。

// FNV-1a 32 位哈希：同一句话永远得到同一个文件名，例如 "很好，保持住" → "3f2a9c1b"
export function voiceKey(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    h ^= c & 0xff; h = Math.imul(h, 0x01000193);
    if (c > 0xff) { h ^= (c >>> 8) & 0xff; h = Math.imul(h, 0x01000193); }
    if (c > 0xffff) { h ^= (c >>> 16) & 0xff; h = Math.imul(h, 0x01000193); }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function voiceFile(text) {
  return `assets/voice/${voiceKey(text)}.m4a`;
}

// 把含 {n} 的提示语展开成第 1 到 repsMax 次
function expand(text, repsMax) {
  if (!text) return [];
  if (!text.includes('{n}')) return [text];
  return Array.from({ length: repsMax }, (_, i) => text.replaceAll('{n}', String(i + 1)));
}

// exercises：config/exercises.json 的 exercises；copy：config/copy.json；repsMax：config/plan.json 的 repsMax；
// planCopy：config/plan.json 的 copy（医嘱护栏 applyGuard 会把 guardWarn 塞进动作的 prompts.warn，不在 exercises.json 里）
export function voiceTexts({ exercises, copy, repsMax, planCopy = {} }) {
  const out = new Set();
  const add = (t) => expand(t, repsMax).forEach((x) => out.add(x));
  (exercises || []).forEach((ex) => Object.values(ex.prompts || {}).forEach(add));
  [copy.stopMessage, copy.lostMessage, copy.lostMessageAnkle, copy.lostDuringHold, copy.interference,
    copy.soundTest, copy.guide?.start, copy.guide?.rep, copy.guide?.done, planCopy.guardWarn].forEach(add);
  (copy.painAfterOptions || []).forEach((o) => add(o.advice));
  return [...out];
}
