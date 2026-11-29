// 语音回答：用浏览器自带的语音识别（Web Speech API 的 SpeechRecognition）听用户说一句话。
//
// 限制（界面和文档里都要说清楚）：
//   - 识别不在本机做，是浏览器把声音发给自己的识别服务：Chrome / 安卓 Chrome → Google，Safari → Apple，Edge → Microsoft。
//     所以要联网；国内不开 VPN 时 Chrome 的识别通常连不上（报 network 错误）。视频仍然只在本机处理。
//   - iPhone 要 iOS 14.5 以上的 Safari，并且在“设置 → Siri”里开着听写 / Siri；微信、QQ 里打开的网页一般用不了。
//   - Firefox、多数国内安卓浏览器（华为、小米、UC、夸克等）没有这个接口，或者有接口但用不了。
// 不支持或出错时自动退回点按钮，按钮始终都在。

const Ctor = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

export function listenSupported() {
  return typeof Ctor === 'function';
}

// 出错时的分类：fatal = 这个浏览器这次用不了，别再试；retry = 可以再试（例如没听到声音）
export function errorKind(code) {
  if (['not-allowed', 'service-not-allowed', 'network', 'audio-capture', 'language-not-supported'].includes(code)) return 'fatal';
  return 'retry'; // no-speech、aborted、未知
}

// listen({ onText(alternatives, isFinal), onEnd(), onError(code) }) → { stop() }
// 每次只听一句（continuous = false），浏览器在说完或静音几秒后自动结束，结束后由调用方决定要不要再听。
export function listen({ onText, onEnd, onError, lang = 'zh-CN' } = {}) {
  if (!listenSupported()) { onError?.('unsupported'); return { stop() {} }; }
  const rec = new Ctor();
  rec.lang = lang;
  rec.continuous = false;
  rec.interimResults = true; // 说到一半就能认出“不疼”，不用等静音
  rec.maxAlternatives = 3;
  let stopped = false;
  rec.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      const alts = [];
      for (let j = 0; j < res.length; j++) alts.push(res[j].transcript);
      onText?.(alts, res.isFinal);
    }
  };
  rec.onerror = (e) => { if (!stopped) onError?.(e.error || 'unknown'); };
  rec.onend = () => { if (!stopped) onEnd?.(); };
  try {
    rec.start();
  } catch (err) {
    // 例如 iPhone 要求必须在点击里才能开始：交给调用方显示“点一下再说”
    setTimeout(() => onError?.('not-allowed'), 0);
  }
  return {
    stop() {
      stopped = true;
      try { rec.abort(); } catch (_) { /* ignore */ }
    },
  };
}
