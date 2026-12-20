// 动作示意动画：侧面小人，用 SVG 自带的 <animate>（SMIL），iOS / 安卓 / 电脑浏览器都支持，不需要视频文件。
// 患侧腿用强调色画；虚线是动作路径。示意图只说明“怎么动”，具体角度以动作说明和康复师要求为准。
// 系统开了“减弱动态效果”时停在第一帧（app.js 调用 pauseAnimations）。
//
// 小人按真人比例：大腿 ≈ 小腿，脚约为小腿的 1/3，坐着时上身（含头）不短于腿。
// 动画用“关节角度”插值再换算成坐标（正向运动学），逐帧采样，所以腿在转动时长度不变、不会伸缩。

const STEPS = 48; // 每个循环采样的帧数
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const rad = (d) => (d * Math.PI) / 180;
const r1 = (n) => Math.round(n * 10) / 10;
// 从点 p 沿角度 deg（屏幕坐标，0° 朝右、90° 朝下）走 len
const at = ([x, y], deg, len) => [x + len * Math.cos(rad(deg)), y + len * Math.sin(rad(deg))];
const pts = (...ps) => ps.map(([x, y]) => `${r1(x)},${r1(y)}`).join(' ');
const angleOf = ([x1, y1], [x2, y2]) => (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
const dist = ([x1, y1], [x2, y2]) => Math.hypot(x2 - x1, y2 - y1);

// 两节连杆：已知起点 a、终点 b 和两节长度，求中间关节；side = -1 / 1 选关节在连线哪一侧
function joint(a, b, l1, l2, side) {
  const d = Math.min(dist(a, b), l1 + l2 - 0.01);
  const cos = Math.min(Math.max((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1), 1);
  return at(a, angleOf(a, b) + side * (Math.acos(cos) * 180) / Math.PI, l1);
}

// 圆弧虚线：圆心 c、半径 r，从角度 a0 到 a1
function arc(c, r, a0, a1) {
  const [x0, y0] = at(c, a0, r);
  const [x1, y1] = at(c, a1, r);
  return `M${r1(x0)} ${r1(y0)} A${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${r1(x1)} ${r1(y1)}`;
}

// keys：关键姿势的参数（角度等），keyTimes：它们在循环里的时间点；pose(params) 返回各部位坐标
function sample(keys, keyTimes, pose) {
  const times = [];
  const poses = [];
  for (let i = 0; i <= STEPS; i += 1) {
    const t = i / STEPS;
    let k = 0;
    while (k < keyTimes.length - 2 && t > keyTimes[k + 1]) k += 1;
    const span = keyTimes[k + 1] - keyTimes[k];
    const u = span > 0 ? ease(Math.min(Math.max((t - keyTimes[k]) / span, 0), 1)) : 0;
    const p = {};
    for (const key of Object.keys(keys[k])) p[key] = keys[k][key] + (keys[k + 1][key] - keys[k][key]) * u;
    times.push(Math.round(t * 10000) / 10000);
    poses.push(pose(p));
  }
  return { times, poses };
}

function anim(attr, values, times, dur) {
  if (values.every((v) => v === values[0])) return '';
  return `<animate attributeName="${attr}" dur="${dur}s" repeatCount="indefinite" calcMode="linear"
    keyTimes="${times.join(';')}" values="${values.join(';')}"/>`;
}

// 一个姿势 = { head:[cx,cy], torso:'x,y x,y', arm:'…', leg:'hip knee ankle toe' }
function figure({ times, poses }, dur) {
  const p0 = poses[0];
  const seq = (k) => poses.map((p) => p[k]);
  return `
    <polyline class="body" points="${p0.arm}">${anim('points', seq('arm'), times, dur)}</polyline>
    <polyline class="body" points="${p0.torso}">${anim('points', seq('torso'), times, dur)}</polyline>
    <circle class="head" r="9" cx="${r1(p0.head[0])}" cy="${r1(p0.head[1])}">
      ${anim('cx', poses.map((p) => r1(p.head[0])), times, dur)}${anim('cy', poses.map((p) => r1(p.head[1])), times, dur)}
    </circle>
    <polyline class="leg" points="${p0.leg}">${anim('points', seq('leg'), times, dur)}</polyline>`;
}

// 床边或沙发边：实心的座面，没有细长的腿（凳子腿容易被姿态模型认成人腿）
const STOOL = `
  <rect class="prop" x="30" y="90" width="80" height="40" rx="8"/>
  <rect class="prop-top" x="26" y="84" width="86" height="9" rx="4.5"/>`;
const FLOOR = (y) => `<line class="floor" x1="16" y1="${y}" x2="204" y2="${y}"/>`;

// 坐姿：臀部 HIP，大腿 40、小腿 36、脚 11；头顶到臀部约 68
const HIP = [84, 88];
const THIGH = 40;
const SHIN = 36;
const FOOT = 11;
const SEATED_TOP = { head: [82, 29], torso: '83,40 84,88', arm: '83,48 95,68 110,82' };

const SCENES = {
  // 坐姿伸膝：大腿不动，小腿绕膝盖抬起，脚尖回勾
  seated_knee_extension() {
    const knee = at(HIP, 0, THIGH);
    const pose = ({ shin, foot }) => {
      const ankle = at(knee, shin, SHIN);
      return { ...SEATED_TOP, leg: pts(HIP, knee, ankle, at(ankle, foot, FOOT)) };
    };
    const rest = { shin: 90, foot: 8 };
    const up = { shin: -4, foot: -80 };
    return `${FLOOR(130)}${STOOL}
      <path class="path" d="${arc(knee, SHIN, 90, -4)}"/>
      ${figure(sample([rest, rest, up, up, rest, rest], [0, 0.18, 0.42, 0.72, 0.94, 1], pose), 5)}`;
  },
  // 坐姿足跟滑动：脚跟贴着地面前后滑，膝盖随之弯、伸（大腿跟着微微抬落）
  seated_heel_slide() {
    const ankleY = 125; // 脚跟下缘正好压在地面上
    const pose = ({ ax }) => {
      const ankle = [ax, ankleY];
      const knee = joint(HIP, ankle, THIGH, SHIN, -1);
      return { ...SEATED_TOP, leg: pts(HIP, knee, ankle, at(ankle, 2, FOOT)) };
    };
    // 起始膝角约 128°（说明：起始 ≥115°），收回到膝角约 90°（说明：弯到大腿和小腿成直角）
    const fwd = { ax: 141.5 };
    const back = { ax: 123 };
    return `${FLOOR(130)}${STOOL}
      <path class="path" d="M146 135 L125 135"/><path class="path-head" d="M130 132 L125 135 L130 138"/>
      ${figure(sample([fwd, fwd, back, back, fwd, fwd], [0, 0.18, 0.45, 0.75, 0.95, 1], pose), 6)}`;
  },
  // 踝泵：长坐在床上，腿伸直，只动脚尖（勾 → 保持 → 绷）；脚跟压在床面上，脚尖不穿床
  ankle_pump() {
    const hip = [70, 90];
    const knee = at(hip, 0, THIGH);
    const ankle = at(knee, 0, SHIN);
    const top = { head: [60, 19], torso: '62,29 70,90', arm: '63,38 76,60 92,82' };
    const pose = ({ foot }) => ({ ...top, leg: pts(hip, knee, ankle, at(ankle, foot, FOOT + 1)) });
    const rest = { foot: -72 };
    const up = { foot: -105 };
    const down = { foot: -12 };
    return `<rect class="prop" x="44" y="36" width="9" height="60" rx="4"/>
      <rect class="prop" x="20" y="100" width="190" height="26" rx="6"/>
      <rect class="prop-top" x="16" y="94" width="198" height="9" rx="4.5"/>
      <path class="path" d="${arc(ankle, 17, -12, -105)}"/>
      ${figure(sample([rest, up, up, down, rest, rest], [0, 0.18, 0.55, 0.78, 0.92, 1], pose), 5)}`;
  },
  // 扶椅微蹲：面朝椅背、手扶椅背，脚不动，屈膝约 30°（膝角 150°，在各阶段目标内），臀部稍向后，背挺直不前探
  chair_mini_squat() {
    const ankle = [116, 124];
    const toe = at(ankle, 10, FOOT);
    const hand = [170, 51];
    const pose = ({ a1, a2, a3 }) => {
      const knee = at(ankle, a1, 31);
      const hip = at(knee, a2, 33);
      const neck = at(hip, a3, 37);
      const shoulder = at(hip, a3, 31);
      const elbow = joint(shoulder, hand, 32, 32, 1);
      return {
        head: at(neck, a3, 10),
        torso: pts(neck, hip),
        arm: pts(shoulder, elbow, hand),
        leg: pts(hip, knee, ankle, toe),
      };
    };
    const stand = { a1: -86, a2: -94, a3: -90 };
    const down = { a1: -78, a2: -108, a3: -87 };
    return `${FLOOR(130)}
      <rect class="prop" x="171" y="48" width="7" height="82" rx="3.5"/>
      <line class="prop-line" x1="174" y1="92" x2="204" y2="92"/><line class="prop-line" x1="202" y1="92" x2="202" y2="130"/>
      ${figure(sample([stand, stand, down, down, stand, stand], [0, 0.2, 0.42, 0.62, 0.85, 1], pose), 4)}`;
  },
};

export function demoSVG(id, label = '') {
  const scene = SCENES[id];
  if (!scene) return '';
  return `<svg class="demo" viewBox="0 0 220 140" role="img" aria-label="${label}">${scene()}</svg>`;
}

export function pauseIfReducedMotion(root) {
  if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll('svg.demo').forEach((s) => { try { s.pauseAnimations(); s.setCurrentTime(0); } catch (_) { /* 不支持就算了 */ } });
}
