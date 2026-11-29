// 准确率测试模式的数据部分：每一组（trial）的记录、汇总统计、导出 CSV。
// 纯函数，不碰 DOM 和 localStorage，测试见 tests/testdata.test.mjs。界面在 js/testmode.js。
//
// 一组 = 一位受试者做一个动作。测试员在旁边对每一次动作手动点按：
//   合格（ok）  受试者做到位并保持够时间、回到起始姿势 → 这是“真实次数”
//   不合格（bad）做了但没到位或没保持够（可以故意做几次，用来测系统会不会多数）
// 系统同时自动计数。计数误差 = 自动次数 − 人工合格次数；|误差| ≤ PASS_ABS_ERROR 算这一组合格。

export const PASS_ABS_ERROR = 2;
export const FRAME_MIN_DT = 1 / 15; // 角度明细最多每秒存 15 帧，够离线重算计数，又不至于撑爆本地存储

// 测试条件：界面按这个顺序显示，CSV 也按这个顺序出列。options 为空表示自由填写。
export const CONDITION_FIELDS = [
  { key: 'tester', label: '测试员', options: [] },
  { key: 'subject', label: '受试者编号', options: [], placeholder: '例如 S01' },
  { key: 'device', label: '设备', options: ['iPhone', '安卓', '电脑'] },
  { key: 'light', label: '光线', options: ['明亮', '一般', '偏暗', '逆光'] },
  { key: 'distance', label: '距离', options: ['1米', '1.5米', '2米', '2.5米以上'] },
  { key: 'view', label: '拍摄角度', options: ['正侧面', '斜45°', '正面'] },
  { key: 'clothing', label: '服装', options: ['短裤', '紧身裤', '宽松长裤', '裙子'] },
  { key: 'background', label: '背景', options: ['简单', '有家具', '杂乱'] },
  { key: 'notes', label: '备注', options: [], placeholder: '例如 穿深色裤子、旁边有人走动' },
];

const round = (v, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);

// 把动作参数写成一句话，方便以后知道这一组用的是哪套标准（术后阶段会改目标角度）
export function describeStandard(ex) {
  const z = (r) => [r?.min !== undefined ? `≥${r.min}` : '', r?.max !== undefined ? `≤${r.max}` : ''].filter(Boolean).join(' ');
  return `起始${z(ex.rest)} 目标${z(ex.target)} 保持${ex.holdSec || 0}秒`;
}

// 一组测试的记录器。t 用和计数器相同的时钟（秒，从这一组开始算）。
export function createTrial({ id, startedAt, conditions, ex, side, facing, source, targetReps, counting, dir, version }) {
  const trial = {
    id, startedAt, conditions: { ...conditions },
    exerciseId: ex.id, exerciseName: ex.name, standard: describeStandard(ex),
    counting: counting ? `余量${counting.marginDeg} 迟滞${counting.hysteresisDeg} 容错${counting.graceSec}s` : '',
    side, facing, source, targetReps, dir, version,
    manual: [],      // { t, kind: 'ok' | 'bad', angle, auto }
    auto: [],        // { t, angle, peak }
    frames: [],      // [t, angle|null, status]  status: o 正常 / l 看不到腿 / r 认错
    nFrames: 0, nLost: 0, nRejected: 0, broken: 0,
    angleMin: null, angleMax: null, duration: 0, stopped: false,
  };
  let lastAngle = NaN;
  let peak = NaN;      // 这一次动作里朝目标方向的极值（伸膝取最大，屈膝取最小）
  let lastFrameT = -Infinity;
  const better = (a, b) => (!Number.isFinite(b) ? a : dir === 'down' ? Math.min(a, b) : Math.max(a, b));

  function frame(t, angle, status, snap) {
    trial.nFrames += 1;
    trial.duration = Math.max(trial.duration, t);
    if (status === 'l') trial.nLost += 1;
    if (status === 'r') trial.nRejected += 1;
    const ok = status === 'o' && Number.isFinite(angle);
    if (ok) {
      lastAngle = angle;
      peak = better(angle, peak);
      trial.angleMin = trial.angleMin === null ? angle : Math.min(trial.angleMin, angle);
      trial.angleMax = trial.angleMax === null ? angle : Math.max(trial.angleMax, angle);
    }
    if (snap?.event === 'hold_broken') trial.broken += 1;
    if (snap?.event === 'rep' || snap?.event === 'done') {
      trial.auto.push({ t: round(t, 2), angle: round(angle), peak: round(peak) });
      peak = NaN;
    }
    if (t - lastFrameT >= FRAME_MIN_DT || snap?.event) {
      trial.frames.push([round(t, 2), ok ? round(angle) : null, status]);
      lastFrameT = t;
    }
  }

  function mark(t, kind) {
    trial.manual.push({ t: round(t, 2), kind, angle: round(lastAngle), auto: trial.auto.length });
  }

  function undo() {
    return trial.manual.pop() || null;
  }

  function counts() {
    const ok = trial.manual.filter((m) => m.kind === 'ok').length;
    const bad = trial.manual.length - ok;
    return { ok, bad, auto: trial.auto.length };
  }

  return { trial, frame, mark, undo, counts };
}

// 一组的汇总行（CSV 一行）
export function trialSummary(trial) {
  const ok = trial.manual.filter((m) => m.kind === 'ok').length;
  const bad = trial.manual.length - ok;
  const auto = trial.auto.length;
  const error = auto - ok;
  const peaks = trial.auto.map((a) => a.peak).filter(Number.isFinite);
  return {
    trial_id: trial.id,
    started_at: trial.startedAt,
    ...Object.fromEntries(CONDITION_FIELDS.map((f) => [f.key, trial.conditions?.[f.key] ?? ''])),
    exercise_id: trial.exerciseId,
    exercise_name: trial.exerciseName,
    side: trial.side,
    camera: trial.facing,
    source: trial.source,
    target_reps: trial.targetReps,
    manual_ok: ok,
    manual_bad: bad,
    auto_reps: auto,
    error,
    abs_error: Math.abs(error),
    pass: Math.abs(error) <= PASS_ABS_ERROR ? 1 : 0,
    hold_broken: trial.broken,
    duration_s: round(trial.duration),
    fps: trial.duration > 0 ? round(trial.nFrames / trial.duration) : null,
    lost_pct: trial.nFrames ? round((100 * trial.nLost) / trial.nFrames) : null,
    rejected_pct: trial.nFrames ? round((100 * trial.nRejected) / trial.nFrames) : null,
    angle_min: round(trial.angleMin),
    angle_max: round(trial.angleMax),
    peak_avg: peaks.length ? round(peaks.reduce((s, v) => s + v, 0) / peaks.length) : null,
    standard: trial.standard,
    counting: trial.counting,
    stopped: trial.stopped ? 1 : 0,
    version: trial.version || '',
  };
}

// 按动作汇总：组数、真实次数、自动次数、平均绝对误差、合格组比例、次数准确率
export function summarizeTrials(trials) {
  const groups = new Map();
  const add = (key, name, s) => {
    if (!groups.has(key)) groups.set(key, { exercise_id: key, exercise_name: name, trials: 0, manual_ok: 0, auto_reps: 0, abs_error_sum: 0, pass: 0 });
    const g = groups.get(key);
    g.trials += 1;
    g.manual_ok += s.manual_ok;
    g.auto_reps += s.auto_reps;
    g.abs_error_sum += s.abs_error;
    g.pass += s.pass;
  };
  for (const t of trials) {
    const s = trialSummary(t);
    add(s.exercise_id, s.exercise_name, s);
    add('ALL', '全部', s);
  }
  return [...groups.values()].map((g) => ({
    exercise_id: g.exercise_id,
    exercise_name: g.exercise_name,
    trials: g.trials,
    manual_ok: g.manual_ok,
    auto_reps: g.auto_reps,
    mae: round(g.abs_error_sum / g.trials, 2),
    pass_rate: round((100 * g.pass) / g.trials),
    // 次数准确率 = 1 − 总绝对误差 / 总真实次数（真实次数为 0 时无意义）
    count_accuracy: g.manual_ok ? round(100 * Math.max(0, 1 - g.abs_error_sum / g.manual_ok)) : null,
  })).sort((a, b) => (a.exercise_id === 'ALL') - (b.exercise_id === 'ALL'));
}

// 每一次动作的明细：人工点按和系统计数各一行，按时间排序
export function eventRows(trial) {
  const base = { trial_id: trial.id, subject: trial.conditions?.subject ?? '', exercise_id: trial.exerciseId };
  const rows = [
    ...trial.manual.map((m, i) => ({ ...base, who: m.kind === 'ok' ? 'manual_ok' : 'manual_bad', n: i + 1, t_s: m.t, angle: m.angle, peak: '', auto_so_far: m.auto })),
    ...trial.auto.map((a, i) => ({ ...base, who: 'auto', n: i + 1, t_s: a.t, angle: a.angle, peak: a.peak, auto_so_far: i + 1 })),
  ];
  return rows.sort((a, b) => a.t_s - b.t_s);
}

export function frameRows(trial) {
  const status = { o: 'ok', l: 'lost', r: 'rejected' };
  return trial.frames.map(([t, angle, s]) => ({ trial_id: trial.id, exercise_id: trial.exerciseId, t_s: t, angle, status: status[s] || s }));
}

function cell(v) {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// 开头加 BOM，Excel 打开中文不乱码
export function toCSV(rows, columns = rows[0] ? Object.keys(rows[0]) : []) {
  const lines = [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))];
  return '﻿' + lines.join('\r\n') + '\r\n';
}
