// 踝点修正测试：npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixAnkle, fixAnkles, ANKLE_FIX_DEFAULTS } from '../js/ankle-fix.js';
import { angleDeg } from '../js/angle.js';

const V = 0.9;
const P = (x, y, visibility = V) => ({ x, y, visibility });

// 侧面坐姿、脚放在地上：膝在踝正上方 shank 像素；脚跟在踝后下方，脚尖在前方。图像 y 向下。
// 真实踝点比脚跟—脚尖连线高 trueH 像素；脚长约 100 像素。
function foot({ shank = 160, trueH = 28, cuffDrop = 0 } = {}) {
  const heel = P(190, 400);
  const toe = P(290, 400);
  const ankle = P(212, 400 - trueH + cuffDrop); // cuffDrop > 0：踝点被裤口拉低
  const knee = P(212, 400 - trueH - shank);
  return { knee, ankle, heel, toe };
}

test('踝点位置合理时原样返回', () => {
  const f = foot();
  const r = fixAnkle(f);
  assert.equal(r.fixed, false);
  assert.equal(r.ankle, f.ankle);
});

test('踝点被裤口拉到鞋面（太低）：沿小腿往上挪到下限，膝角不变', () => {
  const f = foot({ cuffDrop: 24 }); // 只比脚跟—脚尖线高 4 像素
  const hip = P(52, 400 - 28 - 160);
  const before = angleDeg(hip, f.knee, f.ankle);
  const r = fixAnkle(f);
  assert.equal(r.fixed, true);
  const h = 400 - r.ankle.y;
  assert.ok(Math.abs(h - ANKLE_FIX_DEFAULTS.minHeightRatio * 100) < 0.01, `修正后高度 ${h}`);
  assert.ok(Math.abs(angleDeg(hip, f.knee, r.ankle) - before) < 1e-6, '膝角应不变');
  assert.equal(r.ankle.visibility, f.ankle.visibility);
});

test('修正让踝角更接近真实值（踝泵读数）', () => {
  const truth = foot();
  const cuff = foot({ cuffDrop: 24 });
  const real = angleDeg(truth.knee, truth.ankle, truth.toe);
  const wrong = angleDeg(cuff.knee, cuff.ankle, cuff.toe);
  const fixed = angleDeg(cuff.knee, fixAnkle(cuff).ankle, cuff.toe);
  assert.ok(Math.abs(fixed - real) < Math.abs(wrong - real) / 2, `真实 ${real.toFixed(1)}，裤口 ${wrong.toFixed(1)}，修正 ${fixed.toFixed(1)}`);
});

test('脚转动（踝泵勾脚、绷脚）时也按脚自己的方向判断', () => {
  // 把整只脚绕踝点转 30°：踝点相对脚跟—脚尖线的高度不变，不应修正
  const f = foot();
  const rot = (p, deg) => {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    const dx = p.x - f.ankle.x, dy = p.y - f.ankle.y;
    return P(f.ankle.x + dx * c - dy * s, f.ankle.y + dx * s + dy * c);
  };
  for (const deg of [-30, 30]) {
    const r = fixAnkle({ ...f, heel: rot(f.heel, deg), toe: rot(f.toe, deg) });
    assert.equal(r.fixed, false, `转 ${deg}° 不应修正`);
  }
});

test('踝点在脚跟—脚尖线下方（更离谱）也能修', () => {
  const r = fixAnkle(foot({ cuffDrop: 40 }));
  assert.equal(r.fixed, true);
  assert.ok(400 - r.ankle.y > 17);
});

test('脚跟或脚尖看不清时不修', () => {
  const f = foot({ cuffDrop: 24 });
  assert.equal(fixAnkle({ ...f, heel: P(190, 400, 0.2) }).reason, 'foot-hidden');
  assert.equal(fixAnkle({ ...f, toe: P(290, 400, 0.1) }).reason, 'foot-hidden');
});

test('脚朝着镜头（脚长投影太短）时不修，避免乱挪', () => {
  const f = foot({ cuffDrop: 24 });
  const r = fixAnkle({ ...f, toe: P(220, 400) }); // 脚长只有 30 像素，小腿 ~180
  assert.equal(r.fixed, false);
  assert.equal(r.reason, 'foot-ratio');
});

test('最多挪小腿长度的 30%', () => {
  const r = fixAnkle(foot({ cuffDrop: 24 }), { minHeightRatio: 1.2 }); // 故意要求很高
  assert.equal(r.fixed, true);
  assert.ok(Math.abs(r.shift - ANKLE_FIX_DEFAULTS.maxShift) < 1e-9);
});

test('缺点或坐标无效时原样返回', () => {
  const f = foot();
  assert.equal(fixAnkle({ ...f, heel: undefined }).fixed, false);
  assert.equal(fixAnkle({ ...f, ankle: P(NaN, 1) }).fixed, false);
});

test('fixAnkles：只改被修正那一侧的踝点，不改原数组', () => {
  const lm = Array.from({ length: 33 }, () => P(0, 0, 0));
  const bad = foot({ cuffDrop: 24 });
  [lm[25], lm[27], lm[29], lm[31]] = [bad.knee, bad.ankle, bad.heel, bad.toe];
  const good = foot();
  [lm[26], lm[28], lm[30], lm[32]] = [good.knee, good.ankle, good.heel, good.toe];
  const copy = lm.slice();
  const r = fixAnkles(lm);
  assert.deepEqual(r.fixed, { left: true, right: false });
  assert.notEqual(r.landmarks[27], lm[27]);
  assert.equal(r.landmarks[28], lm[28]);
  assert.deepEqual(lm, copy);
  assert.equal(fixAnkles(null).landmarks, null);
});
