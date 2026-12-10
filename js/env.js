// 识别打开网页的环境。微信、QQ 等 App 里的内置浏览器经常拿不到摄像头、也不出声，
// 需要提示用户换到手机自带的浏览器打开。纯函数，测试见 tests/env.test.mjs。

export function inAppBrowser(ua = '') {
  if (/MicroMessenger/i.test(ua)) return 'wechat';
  if (/\bQQ\//i.test(ua) && !/MQQBrowser/i.test(ua)) return 'qq'; // QQ App 内置；QQ 浏览器本身（MQQBrowser）不算
  if (/AlipayClient/i.test(ua)) return 'alipay';
  if (/DingTalk/i.test(ua)) return 'dingtalk';
  return null;
}

export function isIOS(ua = '') {
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua));
}

const APP_NAME = { wechat: '微信', qq: 'QQ', alipay: '支付宝', dingtalk: '钉钉' };

// 给用户看的一句提示：在哪个 App 里、点哪里、选什么
export function openInBrowserTip(ua = '') {
  const app = inAppBrowser(ua);
  if (!app) return '';
  const target = isIOS(ua) ? '“在 Safari 中打开”' : '“在浏览器打开”';
  return `你现在是在${APP_NAME[app]}里打开的，摄像头和声音可能用不了。请点右上角“···”，选择${target}。`;
}
