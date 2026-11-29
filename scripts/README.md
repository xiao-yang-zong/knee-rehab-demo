# 播报录音怎么生成

网页里的语音提示优先播放 `assets/audio/` 里的 mp3（`manifest.json` 记录“句子 → 文件”），没有录音的句子退回手机自带朗读。录音是离线生成、随网页一起部署的，运行时不调任何接口。

## 现在用的模型和音色
- 模型：Kokoro-82M v1.1-zh（hexgrad），用 sherpa-onnx 打包版 `kokoro-multi-lang-v1_1` 在本机 CPU 生成
- 许可：Apache-2.0，可商用（模型包里带 LICENSE）
- 下载：https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_1.tar.bz2（约 365 MB，不进仓库）
- 音色：sid 10（中文女声，音调中等偏低，听起来比较温和）。3–57 是女声，58–102 是男声
- 检查：生成后用开源中文语音识别（sherpa-onnx paraformer-zh-small）回听，199 句里 192 句识别结果和原文一致度 ≥ 85%；不一致的主要是“坐稳”“扶好椅背”这类短词的声调

## 改了文案或想换音色
文案在 `config/voice.json`（鼓励、询问）和 `config/exercises.json`（动作口令）、`config/copy.json`（提示）。改完：

```bash
pip install sherpa-onnx soundfile numpy      # 另需 ffmpeg
node scripts/build-audio.mjs --list          # 看要生成哪些句子
node scripts/build-audio.mjs kokoro <模型目录> [python 路径]
npm test                                     # 有一条测试会检查每一句都有录音
```
只会生成新增或改动的句子，不再用到的旧文件自动删除。换音色就改 `config/voice.json` 里 `tts.kokoro.sid` 再运行。

## 备选：MiniMax
音色更多、能调情绪，但要注册账号、按字数付费：
```bash
MINIMAX_API_KEY=你的key node scripts/build-audio.mjs minimax
```
key 只放环境变量，不要写进任何文件。接口按 2026-11 的官方文档（`/v1/t2a_v2`）写，没有实际调用过，第一次用先核对。用某位成员自己的声音做“音色复刻”，必须先拿到本人书面同意。
