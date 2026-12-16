# 四库与对练报告的离线评测资产

2026-12-16 · [本轮方案](README.md)第一阶段。已从本地题库、旧实现和回归样例中整理出可重复生成的测试材料。下列检查只验证材料、规则与模拟返回，模型听辨效果和实际费用需单独实测。

## 复核方式

在项目根目录使用仓库指定的 Node.js 版本运行。无需密钥、用户录音、数据库或网络。

```sh
node tools/ai-review/prepare.mjs
node --test tools/ai-review/review.test.mjs
```

[生成脚本](../../../tools/ai-review/prepare.mjs)只覆盖已忽略的 `.generated/ai-review/` 内三个同名 JSON 文件。模块可以直接导入，无需修改 App 或 API 运行配置。

| 文件 | 用途 | 来源与范围 |
| --- | --- | --- |
| [rules.json](../../../tools/ai-review/rules.mjs) | 通用规则及六类任务的独立要求 | 整理了[三库判断和取题](../../../services/api/src/ai/learning-review.ts)、[对练点评和总评](../../../services/api/src/ai/practice-review-prompts.ts)、[复诵差异测试](../../../services/api/test/turbo-review.spec.ts)、[航空读法测试](../../../services/api/test/aviation-transcript-normalization.spec.ts)及[反馈对照表](feedback-migration.md)。按任务组合通用规则和本模块规则 |
| [cases.json](../../../tools/ai-review/cases.mjs) | 回归样例及预期 | 原[三库 23 例](../../../services/api/scripts/learning-review-cases.mts)保持不变，另补 39 例。共计 50 条文字、11 条待合成音频脚本和 1 条总评材料。5 条 OPI 样例还需要同一张题图 |
| [domain.json](../../../tools/ai-review/domain.mjs) | 按来源索引可复用资料 | 读取[现行题库](../../../content/question-banks/banks/sentences900/topics)、[航空知识](../../../services/api/src/ai/assets/domain/README.md)、[识别提示](../../../services/api/src/ai/assets/capabilities/transcribe-hints-v1.md)和[历史热词](../../resources/ai/assets/tencent-asr/hotwords.json)，保留原题与资料编号。旧服务商权重、配置和无关例句不带入候选词 |

900 道原题按题目编号核对，逐条文本的集合与旧训练语料一致，保留重复次数。资料含 10 个数字、26 个字母、27 组读法及限制、36 条术语、40 条短语、54 条热词和 21 条识别提示。另有 225 个来自全题库的候选词，6 组历史排除项单独保留，不自动启用。

106 条 900 句语料索引中，53 条仅作提示，7 条只在上下文明确时规范格式，46 条作为已有资料保留。8 处引用是写法变体，涉及 `wind shear` 和 `wind-shear`、`radar vectors` 和 `radar vector`。脚本标记变体，原句不变。候选词不具备改写答案的权限，禁止项不可作为正向提示。

## 评测输入与检查

向模型提供当前题目、必要前文、实际回答及对应媒体。不要将整个样例、资料库或测试标签放进提示词。样例的 `id`、`expected` 只在本地用于核对。`audioText` 仅供合成回答录音，录音样例的 `input` 不含预期回答。`imageId` 只用于查找测试图片，传入实际图片时移除文件名及标识，避免泄露颜色。旧例 `hasUnseenImage` 检查缺图条件下不能猜画面，不替代新版图片题提交前的完整性检查。

| 任务 | 样例数 | 重点对照 |
| --- | ---: | --- |
| 900 句 | 18 | 同一份读为 5151 的音频，分别对照 5131 和 5151。另查航空拼读、航路点、前导零、小数点、否定、词尾、多读和调序 |
| 陆空通话 | 18 | 仅答 FL310 时漏报呼号及最低燃油，不能虚构许可。上轮指令、主动报告、合理简略说法不误判 |
| 故事复诵 | 10 | 同义压缩、遗漏结果、改变事实、增加原因、明确语法错误及较长叙事 |
| OPI | 13 | 用同一张仅含一架蓝色飞机的简图，分别检查事实、推测和观点。另查短答、偏题和忠于原意的润色 |
| 对练单题 | 2 | 有效作答及只打招呼。六项保留描述和建议，无可润色的回答不代写 |
| 对练总评 | 1 | 比较同题前后两次回答，区分一次停顿和多题重复问题，不重传录音 |

[检查器](../../../tools/ai-review/check.mjs)接收本地样例和标准化结果，返回未满足的断言列表。四库结果含 `status`、`answer` 和 `issues`。每项用 `kind` 分类，按题型提供 `sourceQuote`、`answerQuote` 和简短的 `reasonZh`。OPI 还需 `polishedText`。对练单题与总评均查六项 `dimensions`，单题另查 `polishedText` 和 `improvementNote`，总评另查 `overview`。这些名称供测试适配，不规定客户端展示协议。

[九项离线测试](../../../tools/ai-review/review.test.mjs)已通过，覆盖样例隔离、旧例复用、原文引用、重复分类、缺图误判、开发说明混入用户反馈，以及把听不清或请求失败显示成答对等风险。断言通过后还需核对听辨准确性、中文建议是否有用、润色是否忠实、不同录音及重复调用的稳定性。合成语音无法代表真实口音、麦克风和噪声。

[模拟练习](mock-exam-report.md)复用四库逐题结果，不新增整场模型评审。听力、[考试分组规则](../../resources/domain/ICAO考试规则.md)、计费、退出和重试留给业务流程测试，本次离线资产不改变这些行为。
