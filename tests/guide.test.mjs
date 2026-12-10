import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGuide, guideAllowed, GUIDE_TIMING as T } from '../js/guide.js';
import { readFileSync } from 'node:fs';
import { applyGuard } from '../js/plan.js';

// 每 0.1 秒走一步，收集事件和发生的时间
function run(ex, until) {
  const g = createGuide(ex);
  const events = [];
  for (let i = 0; i <= until * 10; i++) {
    const t = i / 10;
    const s = g.update(t);
    if (s.event) events.push([s.event, Math.round(t * 10) / 10, s.reps]);
  }
  return { g, events };
}

test('有保持的动作：准备 → 抬起 → 保持 → 放下 → 记一次 → 歇一下，节奏按配置', () => {
  const { events } = run({ reps: 2, holdSec: 5 }, 60);
  const one = T.moveSec + 5 + T.returnSec;
  assert.deepEqual(events, [
    ['ready', T.startSec, 0],
    ['enter_target', T.startSec + T.moveSec, 0],
    ['held', T.startSec + T.moveSec + 5, 0],
    ['rep', T.startSec + one, 1],
    ['ready', T.startSec + one + T.restSec, 1],
    ['enter_target', T.startSec + one + T.restSec + T.moveSec, 1],
    ['held', T.startSec + one + T.restSec + T.moveSec + 5, 1],
    ['done', T.startSec + 2 * one + T.restSec, 2],
  ]);
});

test('不要求保持的动作（微蹲）：跳过保持，直接提示回到起始', () => {
  const { events } = run({ reps: 1, holdSec: 0 }, 30);
  assert.deepEqual(events.map((e) => e[0]), ['ready', 'held', 'done']);
});

test('做完以后不再出事件', () => {
  const g = createGuide({ reps: 1, holdSec: 2 });
  for (let i = 0; i <= 300; i++) g.update(i / 10);
  assert.ok(g.done);
  assert.equal(g.reps, 1);
  assert.equal(g.update(31).event, null);
});

test('锁屏或切到后台再回来：暂停的时间不算，不会一口气补记没做的次数', () => {
  const g = createGuide({ reps: 10, holdSec: 5 });
  let t = 0;
  for (; t <= T.startSec + 1; t += 0.1) g.update(t); // 刚开始抬腿
  const events = [];
  for (let u = t + 120; u <= t + 121; u += 0.1) { const s = g.update(u); if (s.event) events.push(s.event); } // 锁屏 2 分钟后回来
  assert.equal(g.reps, 0);
  assert.ok(!events.includes('rep'), `回来后不应补记：${events}`);
});

test('保持进度：保持阶段从 0 涨到 1', () => {
  const g = createGuide({ reps: 1, holdSec: 4 });
  let s;
  for (let i = 0; i <= (T.startSec + T.moveSec + 2) * 10; i++) s = g.update(i / 10);
  assert.equal(s.phase, 'hold');
  assert.ok(Math.abs(s.holdProgress - 0.5) < 0.03);
});

test('有安全提醒的动作不提供跟练：微蹲本身；设了屈膝上限后的足跟滑动', () => {
  const ex = JSON.parse(readFileSync(new URL('../config/exercises.json', import.meta.url), 'utf8')).exercises;
  const plan = JSON.parse(readFileSync(new URL('../config/plan.json', import.meta.url), 'utf8'));
  const byId = (id) => ex.find((e) => e.id === id);
  assert.ok(guideAllowed(byId('seated_knee_extension')));
  assert.ok(guideAllowed(byId('seated_heel_slide')));
  assert.ok(guideAllowed(byId('ankle_pump')));
  assert.ok(!guideAllowed(byId('chair_mini_squat')));
  const guarded = applyGuard(byId('seated_heel_slide'), 90, plan);
  assert.ok(guarded.exercise, '这个上限下足跟滑动应该还能做');
  assert.ok(!guideAllowed(guarded.exercise));
});
