// 准确率测试模式（隐藏入口）：网址后面加 ?test=1 打开，?test=0 关闭。普通用户看不到。
// 做什么：测试员在旁边对每一次动作手动点按“合格 / 不合格”，系统照常自动计数；
//         同时记下测试条件（光线、距离、服装……）和角度明细，最后导出 CSV 做准确率报告。
// 和正常训练的区别只有两点：
//   1. 自动计数不会在做满次数时自己结束（由测试员点左上角 × 结束并保存这一组）
//   2. 计数器外面包一层记录器，每一帧的角度和计数事件都记下来
// 计数逻辑本身（js/counter.js）完全不变，测出来的就是线上用户用的那一套。
// 流程和结果表见 docs/accuracy-test.md。数据部分（纯函数）在 js/testdata.js。

import { createCounter } from './counter.js';
import {
  CONDITION_FIELDS, PASS_ABS_ERROR, createTrial, trialSummary, summarizeTrials, eventRows, frameRows, toCSV,
} from './testdata.js';

const VERSION = 'v1.0';
const KEYS = {
  on: 'krd.test.on',
  trials: 'krd.test.trials.v1',
  conditions: 'krd.test.conditions.v1',
  reps: 'krd.test.reps.v1',
};
const DEFAULT_REPS = 20;

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function read(store, key, fallback) {
  try { const raw = store.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (_) { return fallback; }
}
function write(store, key, value) {
  try { store.setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; }
}

// ?test=1 打开后记在这次浏览里（换页面、刷新都还在），?test=0 关闭
function detect() {
  try {
    const q = new URLSearchParams(location.search).get('test');
    if (q === '1') write(sessionStorage, KEYS.on, true);
    if (q === '0') sessionStorage.removeItem(KEYS.on);
    return read(sessionStorage, KEYS.on, false) === true;
  } catch (_) {
    return false;
  }
}

export const enabled = typeof location !== 'undefined' && detect();

const state = {
  exercises: [],
  trials: [],
  conditions: {},
  reps: DEFAULT_REPS,
  active: null,     // { session, rec }
  storageFull: false,
  clearArmed: false,
};

// ---------------- 存取 ----------------

function saveTrials() {
  if (write(localStorage, KEYS.trials, state.trials)) { state.storageFull = false; return; }
  // 存不下：去掉角度明细再存（汇总和每次明细还在），并提示先导出
  state.storageFull = true;
  write(localStorage, KEYS.trials, state.trials.map((t) => ({ ...t, frames: [] })));
}

// ---------------- 训练中：接管计数器 ----------------

export function begin(session) {
  if (!enabled) return;
  // 结算和历史记录都读取本组动作，不能改动共享的训练计划。
  session.ex = { ...session.ex, reps: state.reps };
  session.accuracyTest = true;
  const { ex } = session;
  const real = createCounter({ ...ex, reps: 9999 }); // 不在做满次数时自动结束，由测试员结束
  const rec = createTrial({
    id: `${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}-${Math.random().toString(36).slice(2, 6)}`,
    startedAt: new Date().toISOString(),
    conditions: state.conditions,
    ex,
    side: session.side,
    facing: session.source === 'video' ? 'video' : (session.mirror ? 'front' : 'back'),
    source: session.source,
    targetReps: ex.reps,
    counting: real.zones.counting,
    dir: real.zones.dir,
    version: VERSION,
  });
  let rejectedSeen = session.rejected;
  session.counter = {
    zones: real.zones,
    get reps() { return real.reps; },
    get state() { return real.state; },
    update(angle, t) {
      const snap = real.update(angle, t);
      rec.frame(t, angle, 'o', snap);
      return snap;
    },
    lose(t) {
      const snap = real.lose(t);
      const status = session.rejected !== rejectedSeen ? 'r' : 'l'; // app.js 在“认错”时先把 rejected 加一
      rejectedSeen = session.rejected;
      rec.frame(t, NaN, status, snap);
      return snap;
    },
  };
  state.active = { session, rec };
  const target = $('#hud-target');
  if (target) target.textContent = ex.reps;
  showPad(true);
  refreshPad();
}

// app.js 的 endSession 调用：save 为 true（点 × 结束 或 点“不舒服”）就存这一组，否则丢掉（中途离开、出错）
export function end(session, { save, stopped = false }) {
  if (!enabled || !state.active || state.active.session !== session) return;
  const { rec } = state.active;
  state.active = null;
  showPad(false);
  if (!save) return;
  rec.trial.stopped = stopped;
  state.trials.push(rec.trial);
  saveTrials();
  renderPanel();
}

function now(session) {
  return (performance.now() - session.t0) / 1000; // 和 app.js onFrame 里给计数器的时间是同一个时钟
}

function mark(kind) {
  const a = state.active;
  if (!a) return;
  a.rec.mark(now(a.session), kind);
  refreshPad();
  if (navigator.vibrate) navigator.vibrate(30);
}

function undo() {
  const a = state.active;
  if (!a) return;
  a.rec.undo();
  refreshPad();
}

// ---------------- 界面 ----------------

function injectStyle() {
  const css = `
  .tm-chip{position:fixed;left:12px;bottom:calc(var(--safe-b,0px) + var(--tabbar-h,62px) + 14px);z-index:900;
    border:0;border-radius:999px;padding:8px 14px;font:600 14px/1 -apple-system,system-ui,sans-serif;
    background:#ff9500;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.2)}
  .tm-pad{width:100%;display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:stretch}
  .tm-pad[hidden]{display:none}
  .tm-pad .tm-stat{grid-column:1/-1;background:rgba(0,0,0,.62);color:#fff;border-radius:12px;padding:8px 12px;
    font:600 15px/1.35 -apple-system,system-ui,sans-serif;text-align:center}
  .tm-pad .tm-stat small{display:block;font-weight:400;font-size:12px;opacity:.8}
  .tm-pad button{border:0;border-radius:14px;min-height:64px;font:700 18px/1.1 -apple-system,system-ui,sans-serif;color:#fff}
  .tm-ok{background:#24a148}.tm-bad{background:#d0342c}.tm-undo{background:rgba(0,0,0,.62);padding:0 16px;font-size:15px!important}
  .tm-pad button:active{transform:scale(.97)}
  .tm-panel{position:fixed;inset:0;z-index:1000;overflow:auto;background:var(--bg,#f2f2f7);color:var(--label,#000);
    padding:calc(var(--safe-t,0px) + 12px) 16px calc(var(--safe-b,0px) + 32px);font:15px/1.45 -apple-system,system-ui,sans-serif}
  .tm-panel[hidden]{display:none}
  .tm-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}
  .tm-head h2{margin:0;font-size:22px}
  .tm-card{background:var(--elev,#fff);border-radius:16px;padding:12px 14px;margin:12px 0}
  .tm-card h3{margin:0 0 8px;font-size:15px;color:var(--label-2,#666);font-weight:600}
  .tm-field{margin:8px 0}
  .tm-field > span{display:block;font-size:13px;color:var(--label-2,#666);margin-bottom:4px}
  .tm-opts{display:flex;flex-wrap:wrap;gap:6px}
  .tm-opts button,.tm-btn{border:1px solid var(--sep,#ccc);background:var(--fill,#eee);color:var(--label,#000);
    border-radius:999px;padding:6px 12px;font:inherit;font-size:14px}
  .tm-opts button[aria-pressed="true"]{background:var(--tint,#08788f);color:var(--tint-ink,#fff);border-color:transparent}
  .tm-panel input{width:100%;box-sizing:border-box;border:1px solid var(--sep,#ccc);border-radius:10px;padding:8px 10px;
    font:inherit;background:var(--elev-2,#f2f2f7);color:var(--label,#000)}
  .tm-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
  .tm-btn.primary{background:var(--tint,#08788f);color:var(--tint-ink,#fff);border-color:transparent}
  .tm-btn.danger{color:var(--red,#ff3b30)}
  .tm-warn{color:var(--orange,#ff9500);font-size:13px;margin:6px 0 0}
  .tm-table{width:100%;border-collapse:collapse;font-size:13px}
  .tm-table th,.tm-table td{padding:5px 4px;border-bottom:1px solid var(--sep,#ddd);text-align:right}
  .tm-table th:first-child,.tm-table td:first-child{text-align:left}
  .tm-del{border:0;background:none;color:var(--red,#ff3b30);font:inherit;padding:2px 6px}
  .tm-note{font-size:13px;color:var(--label-2,#666);margin:6px 0 0}`;
  const el = document.createElement('style');
  el.textContent = css;
  document.head.appendChild(el);
}

function buildPad() {
  const host = $('[data-screen="session"] .hud-bottom'); // 放在提示语上面，不挡计数圈（受试者要看）
  if (!host || $('#tm-pad')) return;
  const pad = document.createElement('div');
  pad.className = 'tm-pad';
  pad.id = 'tm-pad';
  pad.hidden = true;
  pad.innerHTML = `
    <div class="tm-stat" id="tm-stat"></div>
    <button type="button" class="tm-ok" id="tm-ok">✓ 合格</button>
    <button type="button" class="tm-bad" id="tm-bad">✗ 不合格</button>
    <button type="button" class="tm-undo" id="tm-undo">撤销</button>`;
  host.insertBefore(pad, host.firstChild);
  $('#tm-ok').addEventListener('click', () => mark('ok'));
  $('#tm-bad').addEventListener('click', () => mark('bad'));
  $('#tm-undo').addEventListener('click', undo);
  // 电脑测试或蓝牙翻页器：空格 / 回车 = 合格，X = 不合格，Z / 退格 = 撤销
  document.addEventListener('keydown', (e) => {
    if (!state.active || e.target.closest?.('input, textarea')) return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'enter' || k === 'pagedown' || k === 'arrowright') { e.preventDefault(); mark('ok'); }
    else if (k === 'x' || k === 'pageup' || k === 'arrowleft') { e.preventDefault(); mark('bad'); }
    else if (k === 'z' || k === 'backspace') { e.preventDefault(); undo(); }
  });
}

function showPad(on) {
  const pad = $('#tm-pad');
  if (pad) pad.hidden = !on;
}

function refreshPad() {
  const a = state.active;
  const el = $('#tm-stat');
  if (!a || !el) return;
  const c = a.rec.counts();
  const who = a.rec.trial.conditions.subject || '未填受试者';
  // 这里故意不显示自动次数：测试员看到系统的数字会被带偏，只按自己看到的点
  el.innerHTML = `已点 ✓ 合格 ${c.ok} · ✗ 不合格 ${c.bad}`
    + `<small>${esc(who)} · 目标 ${state.reps} 次 · 做完点左上角 × 保存这一组</small>`;
}

function buildChip() {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'tm-chip';
  chip.id = 'tm-chip';
  chip.textContent = '测试模式';
  chip.addEventListener('click', () => { renderPanel(); $('#tm-panel').hidden = false; });
  document.body.appendChild(chip);

  const panel = document.createElement('div');
  panel.className = 'tm-panel';
  panel.id = 'tm-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '准确率测试');
  document.body.appendChild(panel);
  panel.addEventListener('click', onPanelClick);
  panel.addEventListener('input', onPanelInput);

  const sync = () => { chip.hidden = (location.hash || '').startsWith('#session'); };
  window.addEventListener('hashchange', sync);
  sync();
}

function fieldHTML(f) {
  const v = state.conditions[f.key] ?? '';
  if (!f.options.length) {
    return `<label class="tm-field"><span>${esc(f.label)}</span><input data-cond="${f.key}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}"></label>`;
  }
  const opts = f.options.map((o) => `<button type="button" data-cond="${f.key}" data-val="${esc(o)}" aria-pressed="${o === v}">${esc(o)}</button>`).join('');
  return `<div class="tm-field"><span>${esc(f.label)}</span><div class="tm-opts">${opts}</div></div>`;
}

function summaryHTML() {
  if (!state.trials.length) return '<p class="tm-note">还没有记录。做完一组点左上角 × 就会存到这里。</p>';
  const rows = summarizeTrials(state.trials).map((g) => `<tr><td>${esc(g.exercise_name)}</td><td>${g.trials}</td><td>${g.manual_ok}</td><td>${g.auto_reps}</td><td>${g.mae ?? ''}</td><td>${g.pass_rate ?? ''}%</td><td>${g.count_accuracy ?? '-'}%</td></tr>`).join('');
  return `<table class="tm-table"><thead><tr><th>动作</th><th>组</th><th>真实</th><th>自动</th><th>平均误差</th><th>合格组</th><th>准确率</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="tm-note">真实 = 人工点的“合格”次数。合格组：|自动 − 真实| ≤ ${PASS_ABS_ERROR}。准确率 = 1 − 总误差 / 总真实次数。</p>`;
}

function trialsHTML() {
  if (!state.trials.length) return '';
  const rows = state.trials.slice().reverse().map((t) => {
    const s = trialSummary(t);
    const time = (t.startedAt || '').slice(11, 16);
    return `<tr><td>${esc(s.subject || '?')} ${esc(s.exercise_name)}<br><small>${esc(time)} ${esc(s.light)} ${esc(s.distance)}</small></td><td>${s.manual_ok}</td><td>${s.auto_reps}</td><td>${s.error > 0 ? '+' : ''}${s.error}</td><td><button type="button" class="tm-del" data-del="${esc(t.id)}">删除</button></td></tr>`;
  }).join('');
  return `<table class="tm-table"><thead><tr><th>受试者 · 动作</th><th>真实</th><th>自动</th><th>误差</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderPanel() {
  const panel = $('#tm-panel');
  if (!panel) return;
  const noSubject = !String(state.conditions.subject || '').trim();
  const exButtons = state.exercises.map((ex) => `<button type="button" class="tm-btn primary" data-start="${esc(ex.id)}">${esc(ex.name)}</button>`).join('');
  panel.innerHTML = `
    <div class="tm-head"><h2>准确率测试</h2><button type="button" class="tm-btn" data-close>关闭</button></div>
    <p class="tm-note">流程：填好条件 → 选动作开始 → 受试者每做一次，按你看到的点“合格”或“不合格” → 做够次数点左上角 × 保存。条件会一直保留，换人只改受试者编号。</p>
    <div class="tm-card"><h3>测试条件（每组都会记下）</h3>${CONDITION_FIELDS.map(fieldHTML).join('')}
      <label class="tm-field"><span>每组目标次数</span><input data-reps type="number" min="1" max="99" inputmode="numeric" value="${state.reps}"></label>
    </div>
    <div class="tm-card"><h3>开始一组</h3><div class="tm-row">${exButtons}</div>
      ${noSubject ? '<p class="tm-warn">还没填受试者编号，导出后分不清是谁做的。</p>' : ''}
      <p class="tm-note">第一次会先弹出训练前确认。扶椅微蹲如果打不开，回“我的情况”把“允许站立承重”选上。</p>
    </div>
    <div class="tm-card"><h3>结果汇总</h3>${summaryHTML()}</div>
    <div class="tm-card"><h3>导出（CSV，Excel 可直接打开）</h3>
      <div class="tm-row">
        <button type="button" class="tm-btn primary" data-export="summary">每组汇总</button>
        <button type="button" class="tm-btn" data-export="events">每次明细</button>
        <button type="button" class="tm-btn" data-export="frames">角度明细</button>
      </div>
      ${state.storageFull ? '<p class="tm-warn">手机存储快满了，最新几组的角度明细没存下。请先导出，再清空。</p>' : ''}
      <p class="tm-note">共 ${state.trials.length} 组，只存在这台手机里。测完当天导出，发到群里汇总。</p>
    </div>
    <div class="tm-card"><h3>已记录的组</h3>${trialsHTML() || '<p class="tm-note">无</p>'}
      <div class="tm-row" style="margin-top:10px"><button type="button" class="tm-btn danger" data-clear>${state.clearArmed ? '再点一次确认清空' : '清空全部测试数据'}</button></div>
    </div>`;
}

function onPanelClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-close')) { $('#tm-panel').hidden = true; return; }
  if (b.dataset.cond) {
    const k = b.dataset.cond;
    state.conditions[k] = state.conditions[k] === b.dataset.val ? '' : b.dataset.val; // 再点一次取消
    write(localStorage, KEYS.conditions, state.conditions);
    renderPanel();
    return;
  }
  if (b.dataset.start) {
    $('#tm-panel').hidden = true;
    location.hash = `#prep/${b.dataset.start}`;
    return;
  }
  if (b.dataset.export) { exportCSV(b.dataset.export); return; }
  if (b.dataset.del) {
    state.trials = state.trials.filter((t) => t.id !== b.dataset.del);
    saveTrials();
    renderPanel();
    return;
  }
  if (b.hasAttribute('data-clear')) {
    if (!state.clearArmed) { state.clearArmed = true; renderPanel(); setTimeout(() => { state.clearArmed = false; }, 4000); return; }
    state.clearArmed = false;
    state.trials = [];
    try { localStorage.removeItem(KEYS.trials); } catch (_) { /* 无痕模式 */ }
    state.storageFull = false;
    renderPanel();
  }
}

function onPanelInput(e) {
  const el = e.target;
  if (el.dataset.cond) {
    state.conditions[el.dataset.cond] = el.value.trim();
    write(localStorage, KEYS.conditions, state.conditions);
  } else if (el.hasAttribute('data-reps')) {
    const n = Math.round(Number(el.value));
    if (n >= 1 && n <= 99) { state.reps = n; write(localStorage, KEYS.reps, n); }
  }
}

function exportCSV(kind) {
  const t = state.trials;
  const rows = kind === 'summary' ? t.map(trialSummary) : kind === 'events' ? t.flatMap(eventRows) : t.flatMap(frameRows);
  if (!rows.length) return;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const name = `rehabgo-${kind}-${stamp}.csv`; // 文件名只用英文和数字
  const blob = new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function init({ exercises }) {
  if (!enabled) return;
  state.exercises = exercises;
  state.trials = read(localStorage, KEYS.trials, []);
  if (!Array.isArray(state.trials)) state.trials = [];
  state.conditions = read(localStorage, KEYS.conditions, {}) || {};
  state.reps = read(localStorage, KEYS.reps, DEFAULT_REPS) || DEFAULT_REPS;
  // 测试员用独立面板标注，普通训练的补记不能混入自动计数。
  // v1.3 起 +1 和它的文字在 .plus-wrap 里（原来的 #plus-note 已删除）
  $('#plus-btn').hidden = true;
  const plus = $('.plus-wrap');
  if (plus) plus.hidden = true;
  injectStyle();
  buildPad();
  buildChip();
  document.documentElement.dataset.testMode = '1';
}
