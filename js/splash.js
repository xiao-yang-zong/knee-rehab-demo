const PLAYING_CLASS = 'splash-playing';
const DONE_CLASS = 'splash-done';
const SPLASH_DURATION_MS = 3260;

const stateMap = new WeakMap();

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function getState(root) {
  let state = stateMap.get(root);
  if (!state) {
    state = { timer: null, bound: false };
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

function setSkipHidden(root, hidden) {
  const skipBtn = root.querySelector('.splash-skip');
  if (skipBtn) skipBtn.hidden = hidden;
}

function focusFirstConsent(root) {
  const input = root.querySelector('#consent-tool');
  // 重看介绍时同意框是隐藏的：焦点给底部按钮（“回到今天”）
  if (!input || input.closest('[hidden]')) {
    root.querySelector('#welcome-go')?.focus();
    return;
  }
  const label = input.closest('label') || input;
  if (label.tagName === 'LABEL' && !label.hasAttribute('tabindex')) {
    label.setAttribute('tabindex', '-1');
  }
  label.focus();
}

function finishSplash(root, moveFocus, { leaving = false } = {}) {
  const state = getState(root);
  clearTimer(state);
  // 焦点正在“跳过”按钮上时它要被隐藏，先把焦点移走，免得焦点丢失（离开欢迎页时不抢焦点）
  if (!leaving && document.activeElement === root.querySelector('.splash-skip')) moveFocus = true;
  root.classList.remove(PLAYING_CLASS);
  root.classList.add(DONE_CLASS);
  setSkipHidden(root, true);
  if (moveFocus) focusFirstConsent(root);
}

function bindSkip(root) {
  const state = getState(root);
  if (state.bound) return;
  const skipBtn = root.querySelector('.splash-skip');
  if (!skipBtn) return;
  skipBtn.addEventListener('click', () => finishSplash(root, true));
  state.bound = true;
}

export function startWelcomeSplash(root) {
  if (!root) return;
  const state = getState(root);
  clearTimer(state);
  bindSkip(root);

  if (prefersReducedMotion()) {
    finishSplash(root, false);
    return;
  }

  setSkipHidden(root, false);
  root.classList.remove(PLAYING_CLASS, DONE_CLASS);
  // 强制重排，确保同一节点重播时关键帧从 0% 重新开始。
  void root.offsetWidth;
  root.classList.add(PLAYING_CLASS);

  state.timer = window.setTimeout(() => {
    finishSplash(root, false);
  }, SPLASH_DURATION_MS);
}

// 离开欢迎页时调用：停掉计时器，直接到终态，不移动焦点
export function stopWelcomeSplash(root) {
  if (!root) return;
  const state = stateMap.get(root);
  if (!state || state.timer === null) return;
  finishSplash(root, false, { leaving: true });
}

export function replayWelcomeSplash(root) {
  if (!root) return;
  if (typeof window !== 'undefined') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  startWelcomeSplash(root);
}
