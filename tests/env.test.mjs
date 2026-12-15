import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inAppBrowser, isIOS, openInBrowserTip } from '../js/env.js';

const WX_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.49(0x18003137) NetType/WIFI Language/zh_CN';
const WX_ANDROID = 'Mozilla/5.0 (Linux; Android 13; V2148A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/111.0.5563.116 Mobile Safari/537.36 XWEB/1110005 MMWEBSDK/20230805 MMWEBID/2585 MicroMessenger/8.0.42.2460(0x28002A35) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const QQ_APP = 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/98 Mobile Safari/537.36 V1_AND_SQ_8.9.0 QQ/8.9.0.9045 NetType/WIFI';
const QQ_BROWSER = 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/98 Mobile Safari/537.36 MQQBrowser/13.4 QQ/13.4';

test('识别微信、QQ 内置浏览器；Safari 和 QQ 浏览器本身不算', () => {
  assert.equal(inAppBrowser(WX_IOS), 'wechat');
  assert.equal(inAppBrowser(WX_ANDROID), 'wechat');
  assert.equal(inAppBrowser(QQ_APP), 'qq');
  assert.equal(inAppBrowser(QQ_BROWSER), null);
  assert.equal(inAppBrowser(SAFARI), null);
  assert.equal(inAppBrowser(''), null);
});

test('提示语：iPhone 说 Safari，安卓说浏览器；正常浏览器不提示', () => {
  assert.ok(isIOS(WX_IOS));
  assert.ok(!isIOS(WX_ANDROID));
  assert.match(openInBrowserTip(WX_IOS), /微信.*在 Safari 中打开/);
  assert.match(openInBrowserTip(WX_ANDROID), /微信.*“在浏览器打开”/);
  assert.equal(openInBrowserTip(SAFARI), '');
});
