# 发现页首批学习材料

这组离线脚本准备 900 句视频、陆空通话和 Airbus Safety First 精读。只读取本机素材并生成本轮内容清单，无需网络、后台凭据或线上数据库。它不会上传或发布内容，也不会把音视频打入 App 安装包。

## 依赖与输入

沿用本机已有的 Python 3.11、NumPy、SoundFile、ONNX Runtime、kokoro-onnx、FFmpeg、FFprobe 和 cwebp。轻量视频转换使用本机的 VideoToolbox 硬件编码器。语音模型目录中应有 `kokoro.onnx` 和 `voices-v1.0.bin`。首次运行从仓库根目录设置以下环境变量。

| 变量 | 本地路径对应的内容 |
| --- | --- |
| `PYTHON` | 已安装上述包的 Python 解释器 |
| `ATC` | 终审目录含 `审听清单.json`、`verification.json`、01 到 10 子目录，每条有 `source.json`、 `audio.m4a`、`captions.json`、`metadata.json` |
| `VIDEOS` | 拥有 `工作台数据.js`、`验收状态.json` 与 `影片/` 的 900 句全集 |
| `DEMO` | 旧的静态工作台根目录，本轮沿用其中四篇完整精读的音频、译文与时间轴 |
| `FLIGHT_OPS` | 与原文文件、`assets/` 同级的 Safety First 本机根目录 |
| `MODELS` | 当前语音模型和音色的父目录 |

另六篇文章由 `.generated/coordination/readings/` 提供带行号的 Markdown 和同名逐段译文 JSON。文章目录可用 `--articles` 指定。截图或示例文案不参与生成。

## 复现

```bash
export PYTHONDONTWRITEBYTECODE=1
scripts=tools/discovery-import
output=.generated/discovery-seed

"$PYTHON" "$scripts/test_seed.py"

# 先复核现有视频、通话和四篇原有精读
"$PYTHON" "$scripts/seed.py" --preview --atc "$ATC" --videos "$VIDEOS" \
  --demo "$DEMO" --flight-ops "$FLIGHT_OPS"
"$PYTHON" "$scripts/verify.py" "$output/preview.json"

# 在已有句界内修复旧朗读的机型发音
"$PYTHON" "$scripts/pronunciation.py" --demo "$DEMO" --models "$MODELS"

# 合成首版，准备全部 22 条的媒体与图片主文件
"$PYTHON" "$scripts/seed.py" --atc "$ATC" --videos "$VIDEOS" \
  --demo "$DEMO" --flight-ops "$FLIGHT_OPS" --models "$MODELS"

# 串行构建轻量副本，抽查字幕与录音后再选入清单
"$PYTHON" "$scripts/mobile.py"
"$PYTHON" "$scripts/seed.py" --mobile --pronunciation-repairs --atc "$ATC" --videos "$VIDEOS" \
  --demo "$DEMO" --flight-ops "$FLIGHT_OPS" --models "$MODELS"
"$PYTHON" "$scripts/verify.py" "$output/seed.json"
"$PYTHON" "$scripts/lookup.py" "$output/seed.json" --demo "$DEMO"
```

若沿用旧音轨，可跳过 `pronunciation.py` 并移除 `--pronunciation-repairs`。新文章每句合成为临时无损分段，时间轴由实际采样数计算。单个合成进程使用 3 个推理线程。缓存储存在输出目录的 `.cache`，更新模型或音色后应换用独立的输出目录。

## 交接

- `seed.json` 仅含三个学习栏目。合并轮播、OPI 热点、备考经验之后由服务端脚本封包，沿用既有登录校验。
- `preview.json` 用于本地联调，只有 16 条。视频用文件 SHA-256 对照用户标为已通过的版本。
- `mobile.json` 对应网页与手机所用的 1080p 轻量视频和封面，视频输出保留原分辨率、帧率、帧数及 AAC 音轨，封面按 130 KB 上限转码。原片和原图只读。
- `seed.lookup.json` 只核对精读及精听的英文正文，按客户端词界和本地内置词库计算。可传 `--dictionary` 追加本地版本。标记出的词形、例句和旧工作台释义都是候选，需单独审核。含数字机型和呼号在 `unsupportedCodes` 单列。
- `seed.verification.json` 记录逐文件校验值、时长、图片尺寸和音频异常。全量解码可以发现缺文件、损坏、空句、时间轴问题，词义和发音仍需对听。
- `internal-sources.json`、`review.json`、`pronunciation.json`、日志和缓存只供内部核验。ATC 原始出处保留在内部清单。运营上线前查阅逐条审核结论。对终审中标记暂缓的音轨，清单保留内容与 `hidden: true`。
- 移交时只读取清单引用的文件。部分原件采用本地符号链接，若要搬到其他机器，需通过服务端打包脚本把引用解析为文件内容。
- 精读同一组内每个英语句子分别计时，整段译文由该组首句携带。图注和标题参与阅读展示，播放器只朗读正文。原英文展示与语音专用释读分开处理。
