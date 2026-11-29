// 语音提示。两层：
//   1. 预录音频（assets/audio/，由 scripts/build-audio.mjs 用开源 TTS 离线生成，随网页一起部署，运行时不调任何接口）：
//      要说的这句话在 manifest.json 里有录音，就播放录音；
//   2. 没有录音（例如文案改了还没重新生成），退回浏览器自带的朗读，并自动挑设备上听起来最自然的中文声音。
// iPhone 要求第一次出声必须发生在用户点击里，所以“开始训练”按钮会先调用 unlock()：
// 录音和朗读都在那一下里先响一次，之后同一个 <audio> 元素就能自动播放。

let zhVoice = null;
let lastSpoken = {};
let clips = {};        // 句子 → 音频文件名
let clipBase = '';
let audio = null;      // 只用一个 <audio> 元素：iPhone 上解锁一次后一直可用
let audioBusyUntil = 0;

// 给中文声音打分：分越高越自然。神经网络 / 在线的“自然”声音最好，其次是各平台的高质量中文声音。
export function scoreVoice(v) {
  if (!v || !/^zh|cmn/i.test(v.lang || '')) return -1;
  const name = `${v.name || ''} ${v.voiceURI || ''}`;
  let s = 0;
  if (/zh[-_]CN|cmn/i.test(v.lang)) s += 20;               // 普通话优先于粤语、台湾腔
  if (/natural|neural|online/i.test(name)) s += 50;         // Edge：Microsoft Xiaoxiao Online (Natural)
  if (/xiaoxiao|xiaoyi|yunxi|晓晓|晓伊/i.test(name)) s += 15;
  if (/premium|enhanced|增强|高级/i.test(name)) s += 30;     // iPhone 下载的增强版声音
  if (/google/i.test(name)) s += 25;                        // 安卓 / Chrome：Google 普通话
  if (/tingting|ting-ting|婷婷|lili|莉莉|yu-shu|语舒/i.test(name)) s += 10;
  if (/eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|bubbles|bad news|jester|organ|whisper|zarvox|superstar/i.test(name)) s -= 40; // macOS / iOS 的搞怪声音
  return s;
}

function pickVoice() {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  let best = null;
  let bestScore = -1;
  for (const v of voices) {
    const s = scoreVoice(v);
    if (s > bestScore) { best = v; bestScore = s; }
  }
  zhVoice = best;
}

if (typeof window !== 'undefined' && window.speechSynthesis) {
  pickVoice();
  window.speechSynthesis.onvoiceschanged = pickVoice;
}

export function voiceSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

// 读取预录音频清单。读不到（还没生成、离线）就一直用系统朗读。
export async function loadAudio(manifestUrl) {
  try {
    const res = await fetch(manifestUrl, { cache: 'no-cache' });
    if (!res.ok) return;
    const m = await res.json();
    clips = m && typeof m.files === 'object' ? m.files : {};
    clipBase = manifestUrl.replace(/[^/]*$/, '');
  } catch (_) {
    clips = {};
  }
}

export function hasClip(text) {
  return !!clips[text];
}

// 提前下载几句话的录音（进入动作准备页时调用），训练时播放不用等网络
export function prefetch(texts) {
  for (const t of texts) if (clips[t]) fetch(clipBase + clips[t]).catch(() => {});
}

function getAudio() {
  if (!audio && typeof Audio === 'function') {
    audio = new Audio();
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
  }
  return audio;
}

function audioPlaying() {
  return !!audio && !audio.paused && !audio.ended;
}

// 播放录音；失败（被浏览器拦、文件丢了）返回 false，由调用方退回系统朗读
function playClip(text, force) {
  const a = getAudio();
  if (!a || !clips[text]) return false;
  try {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    a.pause();
    a.src = clipBase + clips[text];
    a.currentTime = 0;
    audioBusyUntil = force ? Date.now() + 1000 + text.length * 250 : audioBusyUntil;
    a.onended = () => { if (force) audioBusyUntil = 0; };
    const p = a.play();
    if (p && p.catch) p.catch(() => { if (voiceSupported()) speakTTS(text, force); });
    return true;
  } catch (_) {
    return false;
  }
}

export function unlock(text = '开始训练') {
  speak(text, { force: true });
  importantUntil = 0; // 解锁用的这一句不算“重要的话”，后面的提示可以正常打断它
  audioBusyUntil = 0;
}

let importantUntil = 0; // 重要的话（停止、就医建议）播完之前，普通提示不打断它

function busyImportant(now) {
  return (now < importantUntil && window.speechSynthesis?.speaking) || (now < audioBusyUntil && audioPlaying());
}

// key 相同的提示在 minGapMs 内不重复播报，避免刷屏。
// force: 重要的话（停止、很疼的建议），总是立刻打断前一句；
// 普通提示：只打断普通提示，不打断正在播的重要的话（修复 D16：以前每句都无条件打断上一句）。
export function speak(text, { key = text, minGapMs = 2500, force = false } = {}) {
  if (!text) return;
  const now = Date.now();
  if (!force && busyImportant(now)) return;
  if (!force && lastSpoken[key] && now - lastSpoken[key] < minGapMs) return;
  lastSpoken[key] = now;
  if (playClip(text, force)) return;
  if (voiceSupported()) speakTTS(text, force);
}

function speakTTS(text, force) {
  const now = Date.now();
  if (audio) audio.pause();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'zh-CN';
  if (zhVoice) u.voice = zhVoice;
  u.rate = 1.0;
  // 按每秒约 4 个字估算播完的时间；onend 不可靠（部分浏览器不触发），所以用估算兜底
  importantUntil = force ? now + 1000 + text.length * 250 : importantUntil;
  if (force) u.onend = () => { importantUntil = 0; };
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  importantUntil = 0;
  audioBusyUntil = 0;
  if (audio) audio.pause();
  if (voiceSupported()) window.speechSynthesis.cancel();
}

// 等播报结束再做下一件事（例如开始听用户说话，免得把自己的声音当成回答）。
// 部分浏览器 speaking 状态不准，所以最多等 maxMs。
export function whenQuiet(maxMs = 6000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => {
      const tts = voiceSupported() && (window.speechSynthesis.speaking || window.speechSynthesis.pending);
      if (!(tts || audioPlaying()) || Date.now() - t0 > maxMs) setTimeout(resolve, 250);
      else setTimeout(tick, 150);
    };
    setTimeout(tick, 200);
  });
}
