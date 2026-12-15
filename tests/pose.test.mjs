import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startCamera } from '../js/pose.js';

// 假摄像头：记录哪些摄像头被关掉了
function fakeCamera() {
  const stopped = [];
  let n = 0;
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: {
    getUserMedia: async () => { const id = ++n; return { id, getTracks: () => [{ stop: () => stopped.push(id) }] }; },
  } }, configurable: true });
  const video = { srcObject: null, setAttribute() {}, play: async () => {} };
  return { video, stopped };
}

test('摄像头拿到时这次启动已经作废：关掉刚拿到的摄像头，不碰画面上新训练的摄像头', async () => {
  const { video, stopped } = fakeCamera();
  const current = await startCamera(video, 'user'); // 新训练 B 的摄像头
  assert.equal(video.srcObject, current);
  await assert.rejects(startCamera(video, 'user', () => false), { name: 'StaleStart' }); // 旧训练 A 晚到
  assert.equal(video.srcObject, current, '画面还是 B 的');
  assert.deepEqual(stopped, [2], '只关掉 A 自己的摄像头');
});
