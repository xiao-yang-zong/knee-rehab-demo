// 跟练模式：不用摄像头，按固定节奏用语音带着做，每做完一次自动记一次。
// 用在摄像头打不开、模型加载不了、或者识别一直不准的时候，保证患者能把医生要求的组数做完。
// 跟练的次数没有经过摄像头确认，记录和摘要里都会标“跟练”，不算角度。
// 纯函数（输入时间，输出该说哪句话），测试见 tests/guide.test.mjs。

// 一次动作的时间线（秒）：开始做（moveSec）→ 保持（ex.holdSec，没有就跳过）→ 回到起始（returnSec）→ 记一次 → 歇一下（restSec）
export const GUIDE_TIMING = { startSec: 6, moveSec: 3, returnSec: 3, restSec: 2 };

// 有安全提醒（蹲太深、超过医生给的屈膝上限）的动作不提供跟练：不开摄像头就没法提醒，安全侧不放宽。
// ex 要用计划里的那份（医嘱护栏会给动作加上 warn，见 plan.js 的 applyGuard）。
export function guideAllowed(ex) {
  return !ex?.warn && !ex?.prompts?.warn;
}

// 超过这么久没调用 update（手机锁屏、切到别的 App），就认为暂停过：回来后从当前阶段重新计时，不补记没做的次数
export const GUIDE_PAUSE_SEC = 1.5;

export function createGuide(ex, timing = {}) {
  const T = { ...GUIDE_TIMING, ...timing };
  const holdSec = Math.max(Number(ex.holdSec) || 0, 0);
  let phase = 'start';
  let since = 0; // 这一阶段开始的时间
  let reps = 0;
  let done = false;
  let lastT = NaN;

  const length = { start: T.startSec, move: T.moveSec, hold: holdSec, back: T.returnSec, rest: T.restSec };

  function snapshot(event, t) {
    const holdProgress = phase === 'hold' && holdSec > 0 ? Math.min((t - since) / holdSec, 1) : (phase === 'back' ? 1 : 0);
    return { event, phase, reps, done, holdProgress };
  }

  // 每次最多走一个阶段；阶段起点按上一阶段的结束时间算，不按调用时间，节奏不会越走越慢
  function update(t) {
    if (done) return snapshot(null, t);
    if (Number.isFinite(lastT) && t - lastT > GUIDE_PAUSE_SEC) since += t - lastT; // 暂停的时间不算
    lastT = t;
    if (!(t - since >= length[phase])) return snapshot(null, t);
    since += length[phase];
    let event = null;
    switch (phase) {
      case 'start':
      case 'rest':
        phase = 'move'; event = 'ready'; break;
      case 'move':
        if (holdSec > 0) { phase = 'hold'; event = 'enter_target'; } else { phase = 'back'; event = 'held'; }
        break;
      case 'hold':
        phase = 'back'; event = 'held'; break;
      case 'back':
        reps += 1;
        if (reps >= ex.reps) { done = true; phase = 'done'; event = 'done'; } else { phase = 'rest'; event = 'rep'; }
        break;
      default: break;
    }
    return snapshot(event, t);
  }

  return { update, get reps() { return reps; }, get done() { return done; } };
}
