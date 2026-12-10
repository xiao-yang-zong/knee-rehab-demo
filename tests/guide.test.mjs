import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGuide, GUIDE_TIMING as T } from '../js/guide.js';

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

test('做完以后不再出事件；时间跳很大也一次只走一步，不漏说话', () => {
  const g = createGuide({ reps: 1, holdSec: 2 });
  assert.equal(g.update(100).event, 'ready');
  assert.equal(g.update(100).event, 'enter_target');
  assert.equal(g.update(100).event, 'held');
  assert.equal(g.update(100).event, 'done');
  assert.equal(g.update(200).event, null);
  assert.equal(g.reps, 1);
  assert.ok(g.done);
});

test('保持进度：保持阶段从 0 涨到 1', () => {
  const g = createGuide({ reps: 1, holdSec: 4 });
  g.update(T.startSec); g.update(T.startSec + T.moveSec);
  assert.equal(g.update(T.startSec + T.moveSec + 2).holdProgress, 0.5);
});
