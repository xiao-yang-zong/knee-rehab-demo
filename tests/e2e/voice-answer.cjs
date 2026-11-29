// 语音回答“疼不疼”：用假的 SpeechRecognition 模拟说话。
//   第 1 组：先说一句听不懂的“嗯”，再说“不疼” → 自动选中“不疼”，几秒后自动进入下一个动作
//   第 2 组：识别服务连不上（network）→ 显示原因，点按钮照常可用
//   第 3 组：说“很疼” → 选中“很疼”，不自动往下走
// 用法：node tests/e2e/voice-answer.cjs http://127.0.0.1:8092 /tmp/shots tests/e2e/fakepose.js
const { chromium } = require('playwright');
const fs = require('fs');
const [,, BASE, OUT, FAKE] = process.argv;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODE = { seated_knee_extension: 'ext', seated_heel_slide: 'heel', chair_mini_squat: 'squat' };

const FAKE_SR = `
  window.__recs = [];
  class FakeRec {
    constructor() { window.__recs.push(this); this.started = false; }
    start() { this.started = true; }
    abort() { this.aborted = true; }
    stop() {}
    say(text, isFinal = true) {
      const alt = { transcript: text }; const res = [alt]; res.isFinal = isFinal;
      this.onresult?.({ resultIndex: 0, results: [res] });
    }
    end() { this.onend?.(); }
    fail(code) { this.onerror?.({ error: code }); this.onend?.(); }
  }
  window.SpeechRecognition = FakeRec; window.webkitSpeechRecognition = FakeRec;
`;

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, permissions: ['camera'] });
  const page = await ctx.newPage();
  const log = { errors: [] };
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('pageerror', (e) => log.errors.push(String(e)));
  await page.addInitScript(FAKE_SR);
  await page.route('**/vendor/mediapipe/pose/pose.js', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(FAKE, 'utf8') }));
  await page.route('**/config/exercises.json', async (r) => {
    const res = await r.fetch(); const d = await res.json();
    d.exercises.forEach((e) => { if (e.holdSec) e.holdSec = 1; });
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(d) });
  });
  const R = {};
  const lastRec = () => page.evaluate(() => window.__recs.length);
  const waitRec = async (n) => page.waitForFunction((k) => window.__recs.length >= k && window.__recs.at(-1).started, n, { timeout: 30000 });
  const rec = (fn, arg) => page.evaluate(([f, a]) => window.__recs.at(-1)[f](...a), [fn, arg]);

  await page.goto(BASE + '/');
  await page.click('label:has(#consent-tool)'); await page.click('label:has(#consent-doctor)');
  await page.click('#welcome-go');
  await page.click('#setup-choices .choice[data-value="right_knee"]');
  await page.click('#setup-choices .choice[data-value="2to6w"]');
  await page.click('#setup-choices .choice[data-value="yes"]');
  await page.click('label:has(#reps-toggle)');
  for (let i = 0; i < 7; i++) await page.click('#reps-minus');
  await page.click('#setup-finish');
  await page.click('[data-screen="plan"] [data-go="check"]');
  await page.waitForSelector('#check-layer.open');
  await page.click('#check-go');
  await page.waitForSelector('[data-screen="prep"]:not([hidden])');

  async function doSet() {
    const id = (await page.evaluate(() => location.hash)).split('/')[1];
    await page.evaluate((m) => { window.__FAKE_MODE = m; }, MODE[id]);
    await page.click('#start-btn');
    await page.waitForSelector('[data-screen="after"]:not([hidden])', { timeout: 40000 });
    return id;
  }

  // 第 1 组
  R.set1 = await doSet();
  const n0 = await lastRec();
  await waitRec(n0 + 1);
  await page.screenshot({ path: `${OUT}/voice-01-listening.png` });
  R.listenText = await page.textContent('#after-listen-text');
  await rec('say', ['嗯', true]);
  R.notUnderstood = await page.textContent('#after-listen-text');
  await rec('end', []);
  await waitRec(n0 + 2); // 没听懂会再听
  await rec('say', ['不疼', false]); // 说到一半就能认出来
  R.selected1 = await page.$eval('#faces .face-btn.selected', (b) => b.dataset.level);
  R.heard = await page.textContent('#after-listen-text');
  await sleep(300);
  await page.screenshot({ path: `${OUT}/voice-02-heard.png` });
  await page.waitForFunction(() => /秒后自动开始/.test(document.querySelector('#after-next').textContent), null, { timeout: 20000 });
  R.countdown = await page.textContent('#after-next');
  await page.waitForSelector('[data-screen="prep"]:not([hidden])', { timeout: 10000 });
  R.autoNextHash = await page.evaluate(() => location.hash);

  // 第 2 组：识别服务连不上
  R.set2 = await doSet();
  const n1 = await lastRec();
  await waitRec(n1 + 1);
  await rec('fail', ['network']);
  R.networkText = await page.textContent('#after-listen-text');
  await page.screenshot({ path: `${OUT}/voice-03-network.png` });
  await page.click('#faces .face-btn[data-level="yellow"]');
  R.listenHiddenAfterTap = await page.$eval('#after-listen', (b) => b.hidden);
  R.next2 = await page.textContent('#after-next');
  await page.click('#after-next');
  await page.waitForSelector('[data-screen="prep"]:not([hidden])');

  // 第 3 组：network 之后这次打开页面不再自动听；从记录页重新打开开关后恢复
  R.set3 = await doSet();
  await sleep(1500);
  R.blockedListenHidden = await page.$eval('#after-listen', (b) => b.hidden);
  await page.click('#faces .face-btn[data-level="red"]');
  await sleep(6000);
  R.redStays = await page.evaluate(() => location.hash);

  R.errors = log.errors;
  console.log(JSON.stringify(R, null, 2));
  await browser.close();
})();
