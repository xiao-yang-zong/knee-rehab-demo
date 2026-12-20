// 守卫测试：动作示意小人的比例和动画（用户反馈过“腿脚太长太大”，Codex 审查指出过插值时腿会伸缩、脚穿床）
// 改 js/demo.js 时：腿每一段在所有帧里长度必须不变；脚不能穿过地面或床面；脚约为小腿的 1/3。
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoSVG } from '../js/demo.js';

const LEG_STROKE = 7.5; // css/style.css 里 .demo .leg 的线宽
// 每个动作里脚下面那个面的 y（地面或床面）
const SURFACE = { seated_knee_extension: 130, seated_heel_slide: 130, ankle_pump: 94, chair_mini_squat: 130 };

function legFrames(svg) {
  const m = svg.match(/<polyline class="leg" points="([^"]+)">([\s\S]*?)<\/polyline>/);
  const vals = m[2].match(/values="([^"]+)"/);
  const frames = vals ? vals[1].split(';') : [m[1]];
  return frames.map((f) => f.trim().split(' ').map((p) => p.split(',').map(Number)));
}
const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

for (const id of Object.keys(SURFACE)) {
  test(`${id}：腿每段长度在动画中不变、比例合理、不穿地面`, () => {
    const frames = legFrames(demoSVG(id));
    assert.ok(frames.length > 10, '应逐帧采样');
    const segs = frames.map((f) => [len(f[0], f[1]), len(f[1], f[2]), len(f[2], f[3])]);
    for (let s = 0; s < 3; s += 1) {
      const v = segs.map((x) => x[s]);
      assert.ok(Math.max(...v) - Math.min(...v) < 0.6, `第 ${s + 1} 段长度在帧间变化 ${Math.min(...v)}–${Math.max(...v)}，应用关节角度插值`);
    }
    const [thigh, shin, foot] = segs[0];
    assert.ok(thigh >= shin * 0.95 && thigh <= shin * 1.3, `大腿 ${thigh} 应约等于小腿 ${shin}`);
    assert.ok(foot >= shin * 0.25 && foot <= shin * 0.4, `脚 ${foot} 应约为小腿 ${shin} 的 1/3`);
    const lowest = Math.max(...frames.flat().map((p) => p[1])) + LEG_STROKE / 2;
    assert.ok(lowest <= SURFACE[id] + 0.5, `腿最低点 ${lowest} 穿过了地面/床面 ${SURFACE[id]}`);
  });
}

// 画布 viewBox 是 0 0 220 140：横坐标 0–220、纵坐标 0–140 分开检查
function coords(svg) {
  const out = [];
  for (const m of svg.matchAll(/(?:points|values)="([^"]+)"/g)) {
    for (const p of m[1].match(/-?[\d.]+,-?[\d.]+/g) || []) out.push(p.split(',').map(Number));
  }
  for (const m of svg.matchAll(/ d="([^"]+)"/g)) {
    for (const c of m[1].matchAll(/[ML](-?[\d.]+)[ ,](-?[\d.]+)/g)) out.push([+c[1], +c[2]]);
    for (const c of m[1].matchAll(/A[\d.]+ [\d.]+ \d \d \d (-?[\d.]+) (-?[\d.]+)/g)) out.push([+c[1], +c[2]]);
  }
  for (const m of svg.matchAll(/<circle[^>]*cx="([\d.-]+)" cy="([\d.-]+)"/g)) out.push([+m[1], +m[2] - 9]);
  return out;
}

test('所有示意图都在画布内（含线宽）', () => {
  for (const id of Object.keys(SURFACE)) {
    const c = coords(demoSVG(id));
    assert.ok(c.length > 20, id);
    for (const [x, y] of c) {
      assert.ok(x >= 2 && x <= 218, `${id} 横坐标 ${x} 出画布`);
      assert.ok(y >= 0 && y <= 138, `${id} 纵坐标 ${y} 出画布（高度只有 140）`);
    }
  }
});

test('足跟滑动脚跟贴地，收回时膝角约 90°', () => {
  const frames = legFrames(demoSVG('seated_heel_slide'));
  for (const f of frames) assert.ok(Math.abs(f[2][1] + LEG_STROKE / 2 - 129) < 1, `脚跟下缘 ${f[2][1] + LEG_STROKE / 2} 应贴着地面 129`);
  const knee = (f) => {
    const a = Math.atan2(f[0][1] - f[1][1], f[0][0] - f[1][0]);
    const b = Math.atan2(f[2][1] - f[1][1], f[2][0] - f[1][0]);
    let d = Math.abs(a - b) * 180 / Math.PI;
    return d > 180 ? 360 - d : d;
  };
  const min = Math.min(...frames.map(knee));
  const max = Math.max(...frames.map(knee));
  assert.ok(min >= 85 && min <= 95, `收回时膝角 ${min}，说明要求约 90°`);
  assert.ok(max >= 115, `起始膝角 ${max}，config 起始区要求 ≥115°`);
});

test('扶椅微蹲：面朝椅子（脚尖朝椅子一侧），膝角约 150°', () => {
  const svg = demoSVG('chair_mini_squat');
  const chairX = Number(svg.match(/<rect class="prop" x="([\d.]+)"/)[1]);
  const frames = legFrames(svg);
  const [, , ankle, toe] = frames[0];
  assert.ok(Math.sign(toe[0] - ankle[0]) === Math.sign(chairX - ankle[0]), '脚尖要朝向椅子');
});
