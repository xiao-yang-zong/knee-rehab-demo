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
  if (!input) return;
  const label = input.closest('label') || input;
  if (label.tagName === 'LABEL' && !label.hasAttribute('tabindex')) {
    label.setAttribute('tabindex', '-1');
  }
  label.focus();
}

function finishSplash(root, moveFocus) {
  const state = getState(root);
  clearTimer(state);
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

export function replayWelcomeSplash(root) {
  if (!root) return;
  if (typeof window !== 'undefined') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  startWelcomeSplash(root);
}
