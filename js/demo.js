// 动作示意动画：侧面小人，用 SVG 自带的 <animate>（SMIL），iOS / 安卓 / 电脑浏览器都支持，不需要视频文件。
// 患侧腿用强调色画；虚线是动作路径。示意图只说明“怎么动”，具体角度以动作说明和康复师要求为准。
// 系统开了“减弱动态效果”时停在第一帧（app.js 调用 pauseAnimations）。

const SPLINE = '0.45 0 0.25 1';

function anim(attr, frames, keyTimes, dur) {
  const splines = Array(keyTimes.length - 1).fill(SPLINE).join(';');
  return `<animate attributeName="${attr}" dur="${dur}s" repeatCount="indefinite" calcMode="spline"
    keyTimes="${keyTimes.join(';')}" keySplines="${splines}" values="${frames.join(';')}"/>`;
}

// 一个姿势 = { head:[cx,cy], torso:'x,y x,y', arm:'…', leg:'hip knee ankle toe' }
function figure(poses, keyTimes, dur) {
  const p0 = poses[0];
  const seq = (k) => poses.map((p) => p[k]);
  return `
    <polyline class="body" points="${p0.arm}">${anim('points', seq('arm'), keyTimes, dur)}</polyline>
    <polyline class="body" points="${p0.torso}">${anim('points', seq('torso'), keyTimes, dur)}</polyline>
    <circle class="head" r="9" cx="${p0.head[0]}" cy="${p0.head[1]}">
      ${anim('cx', poses.map((p) => p.head[0]), keyTimes, dur)}${anim('cy', poses.map((p) => p.head[1]), keyTimes, dur)}
    </circle>
    <polyline class="leg" points="${p0.leg}">${anim('points', seq('leg'), keyTimes, dur)}</polyline>`;
}

// 床边或沙发边：实心的座面，没有细长的腿（凳子腿容易被姿态模型认成人腿）
const STOOL = `
  <rect class="prop" x="30" y="94" width="80" height="40" rx="8"/>
  <rect class="prop-top" x="26" y="88" width="86" height="9" rx="4.5"/>`;
const FLOOR = (y) => `<line class="floor" x1="16" y1="${y}" x2="204" y2="${y}"/>`;

// 坐姿：臀部 (84,92)，头顶到臀部约 68，大腿 40、小腿 36、脚 11
const SEATED_TOP = { head: [82, 33], torso: '83,44 84,92', arm: '83,52 95,72 110,86' };

const SCENES = {
  seated_knee_extension() {
    const rest = { ...SEATED_TOP, leg: '84,92 124,92 124,128 135,131' };
    const up = { ...SEATED_TOP, leg: '84,92 124,92 160,90 162,79' };
    return `${FLOOR(134)}${STOOL}
      <path class="path" d="M124 128 A36 36 0 0 0 160 92"/>
      ${figure([rest, rest, up, up, rest, rest], [0, 0.18, 0.42, 0.72, 0.94, 1], 5)}`;
  },
  seated_heel_slide() {
    const fwd = { ...SEATED_TOP, leg: '84,92 124,92 144,122 155,126' };
    const back = { ...SEATED_TOP, leg: '84,92 124,92 116,127 127,130' };
    return `${FLOOR(134)}${STOOL}
      <path class="path" d="M152 138 L118 138"/><path class="path-head" d="M123 134 L118 138 L123 142"/>
      ${figure([fwd, fwd, back, back, fwd, fwd], [0, 0.18, 0.45, 0.75, 0.95, 1], 6)}`;
  },
  // 踝泵：长坐在床上，腿伸直，只动脚尖（勾 → 保持 → 绷）
  ankle_pump() {
    const top = { head: [60, 21], torso: '62,31 70,92', arm: '63,40 76,62 92,84' };
    const rest = { ...top, leg: '70,92 108,92 146,92 150,80' };
    const up = { ...top, leg: '70,92 108,92 146,92 141,81' };
    const down = { ...top, leg: '70,92 108,92 146,92 157,99' };
    return `<rect class="prop" x="44" y="36" width="9" height="60" rx="4"/>
      <rect class="prop" x="20" y="100" width="190" height="26" rx="6"/>
      <rect class="prop-top" x="16" y="94" width="198" height="9" rx="4.5"/>
      <path class="path" d="M159 99 A14 14 0 0 0 140 79"/>
      ${figure([rest, up, up, down, rest, rest], [0, 0.18, 0.55, 0.78, 0.92, 1], 5)}`;
  },
  chair_mini_squat() {
    const stand = { head: [104, 15], torso: '104,25 104,62', arm: '104,32 74,44 44,50', leg: '104,62 106,95 104,126 114,128' };
    const down = { head: [97, 23], torso: '98,33 94,70', arm: '98,40 72,50 44,52', leg: '94,70 113,97 104,126 114,128' };
    return `${FLOOR(130)}
      <rect class="prop" x="36" y="48" width="7" height="82" rx="3.5"/>
      <line class="prop-line" x1="40" y1="92" x2="72" y2="92"/><line class="prop-line" x1="70" y1="92" x2="70" y2="130"/>
      ${figure([stand, stand, down, down, stand, stand], [0, 0.2, 0.42, 0.62, 0.85, 1], 4)}`;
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
