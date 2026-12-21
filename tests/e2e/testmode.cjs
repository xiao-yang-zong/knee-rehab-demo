// 准确率测试模式：?test=1 才出现入口；填条件 → 做一组（人工点按 + 自动计数）→ 汇总 → 导出 CSV。
// 用法：node tests/e2e/testmode.cjs http://127.0.0.1:8092 /tmp/shots tests/e2e/fakepose.js
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs');
const [,, BASE, OUT, FAKE] = process.argv;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const R = {};
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, permissions: ['camera'], acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/vendor/mediapipe/pose/pose.js', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(FAKE, 'utf8') }));
    await page.route('**/config/exercises.json', async (r) => {
      const res = await r.fetch(); const d = await res.json();
      d.exercises.forEach((e) => { if (e.holdSec) e.holdSec = 1; });
      r.fulfill({ contentType: 'application/json', body: JSON.stringify(d) });
    });
    const shot = async (name) => { await sleep(500); await page.screenshot({ path: `${OUT}/tm-${scheme}-${name}.png` }); };

    // 普通网址：没有测试入口
    await page.goto(BASE + '/');
    await page.waitForSelector('[data-screen="welcome"]:not([hidden])');
    R[`${scheme}_chipWithoutParam`] = await page.$('#tm-chip') !== null;
    await page.click('.splash-skip', { timeout: 1500 }).catch(() => {}); await page.click('#splash-next'); await page.waitForSelector('#welcome-consent:not([hidden])'); await page.click('label:has(#consent-tool)'); await page.click('label:has(#consent-doctor)');
    await page.click('#welcome-go');
    await page.waitForSelector('[data-screen="setup"]:not([hidden])');
    await page.click('#setup-skip');
    await page.waitForSelector('[data-screen="today"]:not([hidden])');

    // 打开测试模式
    await page.goto(BASE + '/?test=1#today');
    await page.waitForSelector('#tm-chip');
    await shot('01-today-chip');
    await page.click('#tm-chip');
    await page.waitForSelector('#tm-panel:not([hidden])');
    await shot('02-panel-empty');
    await page.fill('[data-cond="tester"]', '小王');
    await page.fill('[data-cond="subject"]', 'S01');
    await page.click('[data-cond="light"][data-val="一般"]');
    await page.click('[data-cond="distance"][data-val="2米"]');
    await page.click('[data-cond="clothing"][data-val="短裤"]');
    await page.fill('[data-reps]', '3');
    await shot('03-panel-filled');
    await page.click('[data-start="seated_knee_extension"]');
    await page.waitForSelector('#check-layer.open');
    await page.click('#check-go');
    await page.waitForSelector('[data-screen="prep"]:not([hidden])');
    await page.evaluate(() => { window.__FAKE_MODE = 'ext'; });
    await page.click('#camera-btn'); // v1.3：先打开“摆手机”弹窗，再点“放好了，开始”
    await page.waitForSelector('#place-layer.open');
    await page.click('#start-btn');
    await page.waitForSelector('[data-screen="session"]:not([hidden])');
    R[`${scheme}_chipHiddenInSession`] = await page.$eval('#tm-chip', (c) => c.hidden);
    R[`${scheme}_target`] = await page.textContent('#hud-target');
    assert.equal(await page.isVisible('#plus-btn'), false);
    // 假姿态每 3.2 秒一次；做满 3 次后不应自动结束
    for (let i = 0; i < 4; i++) { await sleep(3200); await page.click('#tm-ok'); }
    await page.click('#tm-bad');
    await page.click('#tm-ok'); await page.click('#tm-undo');
    await page.keyboard.press('Space'); // 键盘 = 合格
    await shot('04-session-pad');
    R[`${scheme}_stillInSession`] = await page.evaluate(() => location.hash);
    R[`${scheme}_pad`] = await page.textContent('#tm-stat');
    await page.click('#finish-btn');
    await page.waitForSelector('[data-screen="after"]:not([hidden])');
    R[`${scheme}_after`] = await page.textContent('#after-summary');
    assert.equal(R[`${scheme}_target`], '3');
    assert.match(R[`${scheme}_after`], /\/ 3 次/);
    const record = await page.evaluate(async () => (await import('/js/storage.js')).getRecords().at(-1));
    assert.equal(record.target, 3);
    assert.ok(R[`${scheme}_after`].includes(`${record.reps} / 3 次`));
    await page.click('#tm-chip');
    await page.waitForSelector('#tm-panel:not([hidden])');
    await shot('05-panel-result');
    R[`${scheme}_summary`] = await page.$$eval('#tm-panel .tm-table', (t) => t[0].innerText.split('\n').slice(0, 3));
    for (const kind of ['summary', 'events', 'frames']) {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`[data-export="${kind}"]`)]);
      const p = `${OUT}/tm-${scheme}-${kind}.csv`;
      await dl.saveAs(p);
      const lines = fs.readFileSync(p, 'utf8').split('\r\n');
      R[`${scheme}_${kind}`] = { name: dl.suggestedFilename(), rows: lines.length - 2, head: lines[0].slice(0, 140), first: (lines[1] || '').slice(0, 200) };
    }
    // 刷新后数据还在
    await page.reload();
    await page.waitForSelector('#tm-chip');
    await page.click('#tm-chip');
    R[`${scheme}_afterReload`] = await page.$$eval('#tm-panel .tm-table', (t) => t.length);
    // 清空要点两次
    await page.click('[data-clear]'); await page.click('[data-clear]');
    R[`${scheme}_afterClear`] = await page.$$eval('#tm-panel .tm-table', (t) => t.length);
    R[`${scheme}_sw`] = await page.evaluate(() => document.documentElement.scrollWidth);
    R[`${scheme}_errors`] = errors;
    await ctx.close();
  }
  console.log(JSON.stringify(R, null, 2));
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
