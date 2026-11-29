# 用开源 Kokoro-82M v1.1-zh（Apache-2.0）在本机把句子生成成 mp3。由 build-audio.mjs 调用，不单独用。
# 依赖：pip install sherpa-onnx soundfile numpy；以及 ffmpeg。
import json, os, subprocess, sys, tempfile
import numpy as np
import sherpa_onnx
import soundfile as sf

d, jobs_path, out_dir, sid, sr, bitrate = sys.argv[1:7]
cfg = sherpa_onnx.OfflineTtsConfig(
    model=sherpa_onnx.OfflineTtsModelConfig(
        kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
            model=f"{d}/model.onnx", voices=f"{d}/voices.bin", tokens=f"{d}/tokens.txt",
            data_dir=f"{d}/espeak-ng-data", dict_dir=f"{d}/dict",
            lexicon=f"{d}/lexicon-us-en.txt,{d}/lexicon-zh.txt"),
        num_threads=os.cpu_count() or 2),
    rule_fsts=f"{d}/phone-zh.fst,{d}/date-zh.fst,{d}/number-zh.fst",
    max_num_sentences=1)
tts = sherpa_onnx.OfflineTts(cfg)
jobs = json.load(open(jobs_path, encoding="utf8"))
for i, j in enumerate(jobs, 1):
    a = tts.generate(j["text"], sid=int(sid), speed=float(j["speed"]))
    x = np.array(a.samples, dtype=np.float32)
    peak = float(np.abs(x).max() or 1)
    x = x / peak * 0.89  # 统一音量
    pad = np.zeros(int(a.sample_rate * 0.08), dtype=np.float32)  # 前后留一点空白，iPhone 开头不会被吞字
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
        sf.write(f.name, np.concatenate([pad, x, pad]), a.sample_rate)
        tmp = f.name
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", tmp, "-ac", "1", "-ar", sr, "-b:a", bitrate,
                    os.path.join(out_dir, j["file"])], check=True)
    os.unlink(tmp)
    print(f"[{i}/{len(jobs)}] {j['text']}", flush=True)
