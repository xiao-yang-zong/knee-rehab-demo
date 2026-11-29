// 播报文案：从 config/voice.json 挑说法（随机、不连着重复），并列出“所有可能会说的话”给录音脚本用。
// 纯函数模块，app.js 和 scripts/build-audio.mjs 共用，保证录好的句子和实际播报一字不差。测试见 tests/speech-lines.test.mjs。

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
export const JOINT_WORD = { knee: '膝盖', ankle: '脚踝' };

// 做到第 n 次（共 target 次）时用哪一类说法：一半、还剩三次、普通。少于 6 次的组不加里程碑。
export function repKind(n, target) {
  if (target >= 6 && n === Math.ceil(target / 2)) return 'half';
  if (target >= 6 && target - n === 3) return 'lastFew';
  return 'rep';
}

export function createLines(cfg = {}, rand = Math.random) {
  const lines = cfg.lines || {};
  const last = {};
  function pick(key, list, vars) {
    if (!Array.isArray(list) || !list.length) return null;
    let i = Math.floor(rand() * list.length) % list.length;
    if (list.length > 1 && i === last[key]) i = (i + 1) % list.length; // 不连着说同一句
    last[key] = i;
    return fill(list[i], vars);
  }
  return {
    rep: (n, target, fallback) => pick('rep', lines[repKind(n, target)], { n }) ?? fallback,
    done: (fallback) => pick('done', lines.done, {}) ?? fallback,
    askPain: (joint) => pick('askPain', lines.askPain, { joint: JOINT_WORD[joint] || '膝盖' })
      ?? `${JOINT_WORD[joint] || '膝盖'}现在感觉怎么样？可以直接说：不疼、有点疼，或者很疼。`,
    confirm: (level, label, advice) => pick(`confirm-${level}`, lines.confirm?.[level], { label, advice }) ?? `好的，${label}。${advice}`,
  };
}

// 所有可能播报的句子 → 类别（cheer：表扬鼓励，用欢快一点的语气；其余：平静）
export function allSpokenTexts({ exercises = [], copy = {}, voiceCfg = {}, repsMax = 20 }) {
  const out = new Map();
  const add = (t, kind = 'default') => { if (t && !out.has(t)) out.set(t, kind); };
  const L = voiceCfg.lines || {};
  for (const ex of exercises) {
    for (const [k, v] of Object.entries(ex.prompts || {})) {
      if (k === 'rep') { for (let n = 1; n <= repsMax; n++) add(v.replace('{n}', n), 'cheer'); } // 没配 voice.json 时的兜底
      else add(v, k === 'done' || k === 'enter_target' ? 'cheer' : 'default');
    }
  }
  for (const kind of ['rep', 'half', 'lastFew']) {
    for (const s of L[kind] || []) for (let n = 1; n <= repsMax; n++) add(fill(s, { n }), 'cheer');
  }
  for (const s of L.done || []) add(s, 'cheer');
  for (const j of Object.keys(JOINT_WORD)) for (const s of L.askPain || []) add(fill(s, { joint: JOINT_WORD[j] }), 'default');
  for (const o of copy.painAfterOptions || []) {
    add(o.advice);
    for (const s of L.confirm?.[o.level] || []) add(fill(s, { label: o.label, advice: o.advice }));
  }
  for (const k of ['stopMessage', 'lostMessage', 'lostMessageAnkle', 'lostDuringHold', 'interference']) add(copy[k]);
  return out;
}
