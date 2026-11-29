// 踝点修正：挡住“把裤脚最下端认成脚踝”。纯函数模块，不碰页面，测试见 tests/ankle-fix.test.mjs。
//
// 问题：穿长裤时，MediaPipe 常把裤口（贴着鞋面）当成脚踝，踝点比真实位置低一截，可见度分数却仍然很高。
//   - 膝角（髋-膝-踝）：踝点基本是沿着小腿方向往下滑，夹角几乎不变，影响小；
//   - 踝角（膝-踝-脚尖，踝泵用）：踝点是夹角的顶点，往下掉几厘米，读数会差十几度，影响大。
//
// 思路（一句话）：脚是一块“硬的骨头”，脚踝一定在“脚跟—脚尖连线”上方大约脚长的 1/4 处；
// 识别出来的踝点如果贴着这条线（太低），就沿着“膝→踝”的小腿方向往上挪，挪到最低合理高度为止。
//   - 用的是脚自己的坐标系（脚跟、脚尖两个点），所以踝泵时脚转动、脚离地、站着、坐着都成立；
//   - 沿小腿方向挪，膝角不变，只修正踝角和小腿长度；
//   - 只在“明显不合理”时才动，而且只挪到下限，不挪到平均值，宁可少修，不乱修；
//   - 脚跟或脚尖看不清、脚朝着镜头（投影太短）时不修，原样返回。
//
// 数值来源：人体测量表（Drillis & Contini）里，外踝高度约为身高的 0.039，脚长约 0.152，比值约 0.26；
// 穿鞋后脚跟、脚尖点都在鞋底附近，这个比值大约 0.25–0.35。下限取 0.18，留了余量。
// 这些是估算值，没有经过真人校准，真人测试时留意 fixed 的比例。

export const ANKLE_FIX_DEFAULTS = {
  minFootVis: 0.5,     // 脚跟、脚尖可见度都要达到这个值才修正
  minHeightRatio: 0.18, // 踝点到“脚跟—脚尖连线”的距离，至少是脚长的这么多倍
  footShankMin: 0.25,  // 脚长 / 小腿长 小于它：脚朝着镜头或认错了，不修
  footShankMax: 1.3,   // 大于它：同上
  maxShift: 0.3,       // 最多沿小腿往上挪小腿长度的 30%，再多说明别处也错了，只挪到这里
};

// 点 p 到直线 a→b 的有符号距离（像素）。符号本身没有意义，调用方按膝盖在哪一侧统一成“膝盖那侧为正”。
function signedDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  return ((p.x - a.x) * dy - (p.y - a.y) * dx) / Math.hypot(dx, dy);
}

// fixAnkle({ knee, ankle, heel, toe }) → { ankle, fixed, reason? }
//   点都是 { x, y, visibility }（像素坐标）。返回的 ankle 是新对象，保留原来的 visibility。
export function fixAnkle({ knee, ankle, heel, toe }, options = {}) {
  const o = { ...ANKLE_FIX_DEFAULTS, ...options };
  const pts = [knee, ankle, heel, toe];
  if (pts.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return { ankle, fixed: false, reason: 'missing' };
  if ((heel.visibility ?? 0) < o.minFootVis || (toe.visibility ?? 0) < o.minFootVis) return { ankle, fixed: false, reason: 'foot-hidden' };

  const foot = Math.hypot(toe.x - heel.x, toe.y - heel.y);
  const shank = Math.hypot(ankle.x - knee.x, ankle.y - knee.y);
  if (!(foot > 1) || !(shank > 1)) return { ankle, fixed: false, reason: 'degenerate' };
  const r = foot / shank;
  if (r < o.footShankMin || r > o.footShankMax) return { ankle, fixed: false, reason: 'foot-ratio' };

  // 统一成“膝盖那一侧为正”
  const sign = Math.sign(signedDist(knee, heel, toe)) || 1;
  const hK = sign * signedDist(knee, heel, toe);
  const hA = sign * signedDist(ankle, heel, toe);
  const hMin = o.minHeightRatio * foot;
  if (hA >= hMin) return { ankle, fixed: false };
  if (hK <= hMin) return { ankle, fixed: false, reason: 'knee-low' };

  // 踝点 = 膝 + s ×（踝 − 膝），高度随 s 线性变化；解出高度正好等于 hMin 的 s
  let s = (hMin - hK) / (hA - hK);
  s = Math.max(s, 1 - o.maxShift);
  return {
    ankle: { ...ankle, x: knee.x + s * (ankle.x - knee.x), y: knee.y + s * (ankle.y - knee.y) },
    fixed: true,
    shift: 1 - s, // 往上挪了小腿长度的多少
  };
}

// 对整帧关键点做修正（左右两侧都修），返回新数组，不改原数组。
// ids: { left: [膝, 踝, 脚跟, 脚尖], right: [...] }（BlazePose 编号，见 pose.js 的 LM）
export const FOOT_IDS = { left: [25, 27, 29, 31], right: [26, 28, 30, 32] };

export function fixAnkles(landmarks, options = {}) {
  if (!landmarks) return { landmarks, fixed: { left: false, right: false } };
  const out = landmarks.slice();
  const fixed = {};
  for (const side of ['left', 'right']) {
    const [k, a, h, t] = FOOT_IDS[side];
    const r = fixAnkle({ knee: out[k], ankle: out[a], heel: out[h], toe: out[t] }, options);
    if (r.fixed) out[a] = r.ankle;
    fixed[side] = r.fixed;
  }
  return { landmarks: out, fixed };
}
