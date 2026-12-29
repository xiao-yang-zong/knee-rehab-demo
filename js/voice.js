// 语音提示：优先播放预录好的音频（assets/voice/），没有对应音频或播放失败时，才用浏览器自带的朗读功能。
//
// 为什么改成预录音频（v1.2，医院试用反馈“所有设备都没有声音”）：
// - 浏览器朗读在很多安卓手机（尤其国产系统、微信里）根本没有中文语音，调用了也不出声；
// - iPhone 打开静音开关后，浏览器朗读不出声，但普通音频照常播放。
// 音频由 scripts/build-voice.mjs 按配置里的提示语生成；文件名是提示语的哈希（见 voice-texts.js）。
//
// iPhone 要求第一次出声必须发生在用户点击里，所以“开始”按钮会先调用 unlock()。

import { voiceKey } from './voice-texts.js';

const VOICE_DIR = 'assets/voice/';

let zhVoice = null;
let lastSpoken = {};
let clips = null;   // 有预录音频的句子：Set(哈希)。还没加载完时为 null，先用朗读兜底
let audio = null;   // 整个页面共用一个 <audio>：iPhone 上同一个元素在点击里播过一次，之后才能自动播放
let importantUntil = 0; // 重要的话（停止、就医建议）和安全提醒播完之前，级别更低的提示不打断它
let importantLevel = 0; // 正在播的那句的级别：3 重要的话（force），2 蹲太深 / 超过角度，1 慢一点
let pending = null;     // 被安全提醒挡住的最后一句普通提示（如“可以慢慢放下了”），安全提醒播完后补播
let pendingTimer = null;
const PENDING_MAX_AGE_MS = 6000; // 挡住太久的提示已经不合时宜，不再补播

// 朗读兜底时选哪个中文声音。苹果设备（Mac、iPhone）的中文列表排在最前面的是 Eddy、Grandpa、Rocko 这类
// 趣味 / 低质量声音（男声、机器味重、断断续续），以前直接取第一个，所以兜底朗读很难听。
// 现在优先选自然的普通话声音（婷婷等），趣味声音放到最后；都没有才用别的中文声音。
const GOOD_ZH = /tingting|婷婷|lili|莉莉|yu-?shu|语舒|xiaoxiao|晓晓|xiaoyi|晓伊|yunxi|huihui|慧慧|yaoyao|kangkang|google\s*普通话|普通话/i;
const NOVELTY = /eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley|bad news|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|albert|bahh|junior|ralph|fred|kathy/i;
export function chooseVoice(voices = []) {
  const score = (v) => {
    const cn = /zh[-_]CN/i.test(v.lang) ? 4 : /^zh/i.test(v.lang) && !/HK|yue/i.test(v.lang) ? 2 : /^zh/i.test(v.lang) ? 1 : -100;
    return cn + (GOOD_ZH.test(v.name) ? 10 : 0) - (NOVELTY.test(v.name) ? 20 : 0);
  };
  return voices.filter((v) => /^zh/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] || null;
}

function pickVoice() {
  zhVoice = chooseVoice(window.speechSynthesis?.getVoices?.() || []);
}

if (typeof window !== 'undefined' && window.speechSynthesis) {
  pickVoice();
  window.speechSynthesis.onvoiceschanged = pickVoice;
}

function ttsSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function voiceSupported() {
  return typeof window !== 'undefined' && (typeof Audio === 'function' || ttsSupported());
}

// 读入预录音频清单（assets/voice/index.json：{ 哈希: 句子 }）。失败也没关系，全部用朗读兜底。
export async function loadClips() {
  try {
    const res = await fetch(`${VOICE_DIR}index.json`);
    if (!res.ok) throw new Error(String(res.status));
    clips = new Set(Object.keys(await res.json()));
  } catch (_) {
    clips = new Set();
  }
  return clips.size;
}

function getAudio() {
  if (!audio && typeof Audio === 'function') {
    audio = new Audio();
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
  }
  return audio;
}

// 提前下载一个动作要用到的音频，训练时不用等网络。只是让浏览器缓存，不播放。
export function preload(texts) {
  if (!clips) return;
  texts.filter(Boolean).forEach((t) => {
    const k = voiceKey(t);
    if (clips.has(k)) fetch(`${VOICE_DIR}${k}.m4a`).catch(() => {});
  });
}

function ttsSpeak(text, force) {
  if (!ttsSupported()) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'zh-CN';
  if (zhVoice) u.voice = zhVoice;
  u.rate = 1.0;
  if (force) u.onend = endImportant;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

function busy() {
  return (audio && !audio.paused && !audio.ended) || (ttsSupported() && window.speechSynthesis.speaking);
}

function play(text, force) {
  const k = voiceKey(text);
  const a = getAudio();
  if (!a || !clips?.has(k)) { a?.pause(); ttsSpeak(text, force); return; } // 先停掉正在放的录音，免得和朗读同时响
  if (ttsSupported()) window.speechSynthesis.cancel();
  a.pause();
  let fellBack = false; // 播放失败时 error 事件和 play() 的报错可能都会来，只朗读一次
  const fallback = () => { if (!fellBack && a.dataset.key === k) { fellBack = true; ttsSpeak(text, force); } };
  a.dataset.key = k;
  a.onended = force ? endImportant : null;
  a.onerror = fallback;
  a.src = `${VOICE_DIR}${k}.m4a`;
  const p = a.play();
  if (p?.catch) p.catch((err) => { if (err?.name !== 'AbortError') fallback(); });
}

// 在点击事件里调用：让 iPhone 允许之后自动出声。会把 text 这句话播出来。
// 同时用朗读功能静音读一个空格，把朗读也解锁：训练中某段音频加载失败、改用朗读兜底时，iPhone 才能出声。
export function unlock(text = '开始训练') {
  speak(text, { force: true });
  if (ttsSupported() && clips?.has(voiceKey(text))) { // 先播音频（play 里会 cancel 朗读），再静音读，免得被立刻取消
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  }
  importantUntil = 0; // 解锁用的这一句不算“重要的话”，后面的提示可以正常打断它
  importantLevel = 0;
}

// 重要的话 / 安全提醒播完：补播被挡住的普通提示
function endImportant() {
  importantUntil = 0;
  importantLevel = 0;
  flushPending();
}

function flushPending() {
  clearTimeout(pendingTimer);
  pendingTimer = null;
  if (!pending) return;
  const now = Date.now();
  if (now - pending.at > PENDING_MAX_AGE_MS) { pending = null; return; }
  if (now < importantUntil && busy()) { schedulePending(); return; }
  const { text, key } = pending;
  pending = null;
  lastSpoken[key] = now;
  play(text, false);
}

function schedulePending() {
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(flushPending, Math.max(importantUntil - Date.now(), 0) + 150);
}

// key 相同的提示在 minGapMs 内不重复播报，避免刷屏。
// force: 重要的话（停止、很疼的建议），总是立刻打断前一句；
// urgent: 安全提醒的级别（1 慢一点，2 蹲太深 / 超过医生给的角度；true 当 1）：打断同级或更低的，不被更低的打断，仍按 minGapMs 不重复；
// 普通提示：不打断正在播的重要的话和安全提醒；被挡住的最后一句等它们播完再补播（太久了就不补）。
export function speak(text, { key = text, minGapMs = 2500, force = false, urgent = 0 } = {}) {
  if (!text || !voiceSupported()) return;
  const now = Date.now();
  const level = force ? 3 : Number(urgent) || 0;
  if (!force && now < importantUntil && busy() && level < importantLevel) {
    if (!level) { pending = { text, key, at: now }; schedulePending(); }
    return;
  }
  if (!force && lastSpoken[key] && now - lastSpoken[key] < minGapMs) return;
  lastSpoken[key] = now;
  if (level) {
    // 按每秒约 4 个字估算播完的时间；ended / onend 不可靠（部分浏览器不触发），所以用估算兜底
    importantUntil = now + 1000 + text.length * 250;
    importantLevel = level;
    if (pending) schedulePending();
  } else if (now >= importantUntil || !busy()) {
    importantLevel = 0;
  }
  play(text, level > 0);
}

export function stopSpeaking() {
  importantUntil = 0;
  importantLevel = 0;
  pending = null;
  clearTimeout(pendingTimer);
  if (audio) audio.pause();
  if (ttsSupported()) window.speechSynthesis.cancel();
}

// 现在用的是哪种声音，给“试听声音”按钮显示：clip = 预录音频，tts = 浏览器朗读，none = 都不行
export function voiceMode(text) {
  if (clips?.has(voiceKey(text)) && typeof Audio === 'function') return 'clip';
  return ttsSupported() ? 'tts' : 'none';
}
