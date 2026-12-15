// 准确率测试模式的数据部分：npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCounter } from '../js/counter.js';
import { createTrial, trialSummary, summarizeTrials, eventRows, frameRows, toCSV, describeStandard, FRAME_MIN_DT } from '../js/testdata.js';

const config = JSON.parse(readFileSync(new URL('../config/exercises.json', import.meta.url), 'utf8'));
const ex = (id) => config.exercises.find((e) => e.id === id);

function newTrial(id = 'seated_knee_extension', conditions = { subject: 'S01', light: '明亮' }) {
  const e = ex(id);
  const c = createCounter({ ...e, reps: 9999 });
  const r = createTrial({ id: 't1', startedAt: '2026-11-29T10:00:00Z', conditions, ex: e, side: 'right', facing: 'front', source: 'camera', targetReps: 20, counting: c.zones.counting, dir: c.zones.dir, version: 'v1.0' });
  return { c, r };
}

// 模拟真实帧：计数器和记录器同时喂
function feed({ c, r }, segments, fps = 30, t0 = 0) {
  let t = t0;
  for (const [angle, sec] of segments) {
    for (let i = 0; i < Math.round(sec * fps); i++) {
      if (angle === null) r.frame(t, NaN, 'l', c.lose(t));
      else r.frame(t, angle, 'o', c.update(angle, t));
      t += 1 / fps;
    }
  }
  return t;
}

test('记录器：自动计数和人工点按分开记，误差 = 自动 − 人工合格', () => {
  const h = newTrial();
  let t = feed(h, [[95, 1]]);
  for (let k = 0; k < 3; k++) {
    t = feed(h, [[170, 5.5], [95, 1]], 30, t);
    h.r.mark(t, 'ok');
  }
  h.r.mark(t, 'bad'); // 测试员看到一次没到位
  h.r.mark(t, 'ok');  // 点多了一次……
  assert.equal(h.r.undo().kind, 'ok'); // ……撤销
  const s = trialSummary(h.r.trial);
  assert.equal(s.auto_reps, 3);
  assert.equal(s.manual_ok, 3);
  assert.equal(s.manual_bad, 1);
  assert.equal(s.error, 0);
  assert.equal(s.pass, 1);
  assert.equal(s.subject, 'S01');
  assert.equal(s.light, '明亮');
  assert.equal(s.angle_max, 170);
  assert.equal(s.peak_avg, 170);
});

test('看不到腿的帧计入 lost_pct，不更新角度极值', () => {
  const h = newTrial();
  feed(h, [[95, 1], [null, 1]]);
  const s = trialSummary(h.r.trial);
  assert.equal(s.lost_pct, 50);
  assert.equal(s.angle_min, 95);
  assert.equal(s.angle_max, 95);
});

test('屈膝动作（足跟滑动）的峰值取最小角度', () => {
  const h = newTrial('seated_heel_slide');
  feed(h, [[125, 1], [80, 11], [70, 0.5], [125, 1]]);
  assert.equal(h.r.trial.auto.length, 1);
  assert.equal(h.r.trial.auto[0].peak, 70);
});

test('角度明细降采样到每秒最多 15 帧', () => {
  const h = newTrial();
  feed(h, [[95, 2]], 60);
  const n = h.r.trial.frames.length;
  assert.ok(n <= Math.ceil(2 / FRAME_MIN_DT) + 2, `frames=${n}`);
  assert.ok(n >= 25);
  assert.equal(frameRows(h.r.trial)[0].status, 'ok');
});

test('汇总：误差超过 2 次的组不合格，准确率按总误差算', () => {
  const mk = (id, ok, auto) => ({
    id, exerciseId: 'a', exerciseName: '动作A', conditions: {}, frames: [],
    manual: Array.from({ length: ok }, (_, i) => ({ t: i, kind: 'ok' })),
    auto: Array.from({ length: auto }, (_, i) => ({ t: i, peak: 160 })),
    nFrames: 0, duration: 0, broken: 0,
  });
  const g = summarizeTrials([mk('1', 20, 20), mk('2', 20, 17), mk('3', 20, 21)]);
  const a = g.find((x) => x.exercise_id === 'a');
  assert.equal(a.trials, 3);
  assert.equal(a.manual_ok, 60);
  assert.equal(a.auto_reps, 58);
  assert.equal(a.mae, 1.33);
  assert.equal(a.pass_rate, 66.7);
  assert.equal(a.count_accuracy, 93.3); // 1 − 4/60
  assert.equal(g[g.length - 1].exercise_id, 'ALL');
});

test('每次明细按时间排序，人工和自动交错', () => {
  const h = newTrial();
  let t = feed(h, [[95, 1], [170, 5.5], [95, 0.5]]);
  h.r.mark(t + 0.2, 'ok');
  const rows = eventRows(h.r.trial);
  assert.deepEqual(rows.map((r) => r.who), ['auto', 'manual_ok']);
});

test('CSV：带 BOM，逗号和引号会转义，空值留空', () => {
  const csv = toCSV([{ a: '有,逗号', b: 'say "hi"', c: null, d: NaN, e: 3 }]);
  assert.ok(csv.startsWith('﻿a,b,c,d,e\r\n'));
  assert.ok(csv.includes('"有,逗号","say ""hi""",,,3'));
});

test('动作标准写成一句话，方便核对用的是哪个阶段的参数', () => {
  assert.equal(describeStandard(ex('seated_knee_extension')), '起始≤120 目标≥160 保持5秒');
});
