// 开屏动画（欢迎页第一页）：Logo 里的腿伸一次膝、落回后出“1 次”；
// 品牌名、主标语、三条亮点逐字逐行出现，最后浮现“继续”按钮。
// 文字拆成一个个 .ch（读屏读 .sr-only 里的整句），每个字的出场时间写在 --d（毫秒）里，CSS 负责动画。
// 系统开了“减弱动态效果”时不播，直接终态。

const PLAYING_CLASS = 'splash-playing';
const DONE_CLASS = 'splash-done';

// 出场节奏（毫秒）：先品牌，再标语，再三条亮点一行一行，最后“继续”
const TIMING = [
  { sel: '.splash-brand-zh', start: 200, step: 100 },
  { sel: '.splash-brand-en', gap: 40, step: 35 },
  { sel: '.splash-headline', gap: 160, step: 55 },
  { sel: '.splash-highlights li:nth-child(1) .splash-fx', gap: 240, step: 35, icon: true },
  { sel: '.splash-highlights li:nth-child(2) .splash-fx', gap: 180, step: 35, icon: true },
  { sel: '.splash-highlights li:nth-child(3) .splash-fx', gap: 180, step: 35, icon: true },
];
const CHAR_MS = 550; // 单个字的动画时长（和 CSS 的 splash-char 一致）
const NEXT_GAP = 300; // 最后一行出完后多久浮现“继续”
const NEXT_MS = 700;

const stateMap = new WeakMap();

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getState(root) {
  let state = stateMap.get(root);
  if (!state) {
    state = { timer: null, bound: false, total: 0 };
    stateMap.set(root, state);
  }
  return state;
}

function clearTimer(state) {
  if (state.timer !== null) {
    clearTimeout(state.timer);
    state.timer = null;
  }
}

// 把元素里的文字拆成一个个字（保留里面的 <span>，例如薄荷色的 Go），只拆一次
function splitChars(el) {
  if (el.dataset.split) return [...el.querySelectorAll('.ch')];
  const text = el.textContent;
  const visual = document.createElement('span');
  visual.setAttribute('aria-hidden', 'true');
  [...el.childNodes].forEach((n) => visual.appendChild(n));
  const wrap = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        for (const c of child.textContent) {
          if (/\s/.test(c)) { frag.appendChild(document.createTextNode(c)); continue; }
          const s = document.createElement('span');
          s.className = 'ch';
          s.textContent = c;
          frag.appendChild(s);
        }
        child.replaceWith(frag);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        wrap(child);
      }
    });
  };
  wrap(visual);
  const sr = document.createElement('span');
  sr.className = 'sr-only';
  sr.textContent = text;
  el.append(sr, visual);
  el.dataset.split = '1';
  return [...visual.querySelectorAll('.ch')];
}

// 算出每个字的出场时间，返回整段动画结束的时间
function schedule(root) {
  let t = 0;
  TIMING.forEach((step) => {
    const el = root.querySelector(step.sel);
    if (!el) return;
    const chars = splitChars(el);
    t = step.start ?? t + step.gap;
    if (step.icon) {
      const icon = el.closest('li')?.querySelector('.splash-icon');
      if (icon) icon.style.setProperty('--d', String(t));
    }
    chars.forEach((ch, i) => ch.style.setProperty('--d', String(t + i * step.step)));
    t += Math.max(chars.length - 1, 0) * step.step + CHAR_MS * 0.3;
  });
  const next = root.querySelector('.splash-next');
  const nextAt = t + NEXT_GAP;
  if (next) next.style.setProperty('--d', String(nextAt));
  return nextAt + NEXT_MS;
}

function setSkipHidden(root, hidden) {
  const skipBtn = root.querySelector('.splash-skip');
  if (skipBtn) skipBtn.hidden = hidden;
}

function finishSplash(root, moveFocus, { leaving = false } = {}) {
  const state = getState(root);
  clearTimer(state);
  // 焦点正在“跳过”按钮上时它要被隐藏，先把焦点移到“继续”（离开欢迎页时不抢焦点）
  if (!leaving && document.activeElement === root.querySelector('.splash-skip')) moveFocus = true;
  root.classList.remove(PLAYING_CLASS);
  root.classList.add(DONE_CLASS);
  setSkipHidden(root, true);
  const next = root.querySelector('.splash-next');
  if (next) next.disabled = false;
  if (moveFocus) root.querySelector('.splash-next')?.focus();
}

function bindSkip(root) {
  const state = getState(root);
  if (state.bound) return;
  root.querySelector('.splash-skip')?.addEventListener('click', () => finishSplash(root, true));
  state.bound = true;
}

export function startWelcomeSplash(root) {
  if (!root) return;
  const state = getState(root);
  clearTimer(state);
  bindSkip(root);
  const total = schedule(root);

  if (prefersReducedMotion()) {
    finishSplash(root, false);
    return;
  }

  setSkipHidden(root, false);
  // “继续”还没浮现时不能点、不能被 Tab 选中；播完或点“跳过”后启用
  const next = root.querySelector('.splash-next');
  if (next) next.disabled = true;
  root.classList.remove(PLAYING_CLASS, DONE_CLASS);
  void root.offsetWidth; // 强制重排，重播时关键帧从头开始
  root.classList.add(PLAYING_CLASS);
  state.timer = window.setTimeout(() => finishSplash(root, false), total);
}

// 不播动画，直接显示终态（例如从第二页返回第一页）
export function showWelcomeSplashFinal(root) {
  if (!root) return;
  schedule(root);
  finishSplash(root, false, { leaving: true });
}

// 离开欢迎页时调用：停掉计时器，直接到终态，不移动焦点
export function stopWelcomeSplash(root) {
  if (!root) return;
  const state = stateMap.get(root);
  if (!state || state.timer === null) return;
  finishSplash(root, false, { leaving: true });
}
