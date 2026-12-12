# 紧急情况词组退阶练习初版

范围：飞猪 ICAO → 专项训练 → 900句退阶（按用户后续要求从发现迁移）。本轮仅交付 develop 本地统一测试台，不发布正式环境或构建移动端包。

材料来自用户提供的《紧急情况名词词组.doc》：234条主题归属，合并完全重复条目后225个词组，保留8类归属。未使用《四个音节及以上英文单词.xlsx》。原有24条的顺序及 `phrases-0` 至 `phrases-23` 身份不变。

`emergency-source.json` 保留提取记录；`emergency-phrases.json` 保存整理结果、明确的词形／表达别名、题目身份和核对原文。逐条核对得到632条关联；不使用模糊相似度自动绑定。复数、缩写、词序改写等采用逐项别名，例如 `brakes have seized`、`foaming the runway`、`contamination in our fuel tanks`。修正中英文交界处重复抽取的 APU、ADS-B、GPS 和 FL300 数字。

原材料中 `minimum safe altitude (MEA)` 的缩写与题库原句用法存在差异，本轮关联按完整英文 `minimum safe altitude` 核对，未将所有 MEA 题目视作该词组的对应题目。专业措辞最终可在下一轮统一审定。

词组音频为 macOS Samantha 英语语音合成，存为225个 AAC/m4a 资源，使用既有 StudyAudioPlayer 播放；原句进入真实题库学习页并使用该页的资源、权限和录音流程。没有添加模拟录音。

本轮实现：看词记忆、听音辨义、释义展开、认识／待巩固、目录、前后词组、关联原句展开及跳转。词组位置、展开状态、学习模式按账号保存在既有训练记录模块中；原句通过固定返回地址回到词组页。正式题库内容未修改。

验证：全量225词组及632关联的内容测试、旧身份兼容、训练记录及位置的账号隔离／清除、恢复词组并保存上下文后进入真实题目；共8项聚焦测试。TypeScript检查通过。最终浏览器体验及测试台交付情况在交付时记录。

## 入口调整与验证

发现功能区统一为 AI 对练、单词学习、随身听、模拟练习一行四项，图标与字体共用样式。教师端与学员端第五个入口为专项训练；教师端将已有我的学生页面接入第四个快捷入口。两个训练路由均使用当前账号的飞猪审核身份守卫，仅 approved 的 teacher/student 可进入。不增加作业、学习空间集成。修复8类主题标题提取时被顿号截断的问题。

6个相关测试套件、19项测试通过，TypeScript及聚焦ESLint通过。测试台浏览器实测词组2 → 原句444 → 返回词组，位置、中文释义展开和认识标记均保留。迁移后的入口另行在最终develop测试台核验。


## TestFlight 前词组修订（2026-12-06）

依据 [FAA Pilot/Controller Glossary](https://www.faa.gov/Air_Traffic/publications/atpubs/pcg_html/glossary-m.html)，MEA 表示 minimum en route IFR altitude。原材料的 `minimum safe altitude (MEA)` 混用了不同概念。本轮保留题库原句实际使用的 `minimum safe altitude`，删除错误括注，不自动替换成另一个缩写；用户原始材料不改。

`phrases-104` 的身份、中文、主题及五条原句关联不变，去掉与正文重复的别名。只重新合成该词组的 Samantha AAC/m4a，解码通过；独立转写显示旧音频含 MEA，新音频仅为 Minimum safe altitude。新音频 SHA-256 为 `e54d4d80e5ccf1a75510a3f75b22d9fed3d7d86e0240e4b70150aa103a48f4c6`。新增覆盖旧认识状态／展开位置恢复与原句跳转的回归。
