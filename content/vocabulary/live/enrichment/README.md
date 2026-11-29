# 航空词汇扩展内容

本目录是本轮词汇内容实施的数据与审计入口，不增加项目长期规则。运行时仍使用唯一的 `../release.json`，没有第二套词库或在线生成依赖。

## 来源与覆盖边界

每个现有词条都会生成 `learningContent`。`coverage.json` 逐词列出已找到的字段和仍无可信依据的字段，不能把“全部词条已处理”解释为“每个词条的所有内容均已补齐”。没有依据的派生关系和词根不生成，不通过截词、猜后缀或调用付费 AI 补数。

- **题库例句**：按陆空通话题目 → 九百句 → 听力 → OPI 题目 → 陆空通话答案的优先级查找。只使用现有完整英文字段与其对应完整中文字段，保留题库、专题、题目和字段标识；不采用选择题干扰选项，不将片段与整段译文配对。过长、缺少中文或非航空语境的素材不纳入候选。同优先级内先选短且完整的素材，结果可重复构建。
- **没有合格题库例句**：保留已有人审航空词库例句，标为“词库既有航空例句”，不伪装成真实题库句，不自动另造句。
- **例句音频**：真实题库例句作为可溯源文本呈现。原有词库例句保留为补充例句，播放按钮只出现在与既有发音文件完全对应的原句旁。题库原音频的会员授权不因词汇引用而放宽，离线词库包也继续使用原来的可用资源。
- **词组搭配**：只引用现有航空词库/航空查词库中实际存在且包含目标词的词组；查词库补充候选必须在航空题库中有匹配证据。优先级同上。沿用词库的中文释义，最多展示五条。未把相邻任意几个词机械当成词组。
- **派生词与同根词**：`derivations.json` 只保留 Princeton WordNet 3.0 的明确 `+`（derivationally related form）关系，词汇范围限于已有航空词库及航空查词库。查词库补充词还必须有航空题库出现证据。关系是词形关联，不声称每一对的派生方向；释义沿用现有航空释义。`derivation-exclusions.json` 排除已识别的多义词错配，例如 tower 在此词库表示塔台，而非 tow 所对应的牵引者。
- **词根与构词**：`roots.json` 中有来源的明确白名单。包含词根、前缀和构词成分，不能由相同开头自动推广到其他词。说明采用航空场景，不以词根解释代替专业释义。

## 维护与验证

修改审核来源后运行：

```sh
python3 tools/curate-vocabulary-live.py
node tools/build-vocabulary-live.mjs build
node tools/build-vocabulary-live.mjs check
node --test tools/vocabulary-live-content.test.mjs
```

原题库音频、题库文本、旧词条 ID、旧发音文本均未修改。本轮新 live 版本为 9，基于测试环境真实已发布的 v8（1667词）；旧版客户端缓存仍可读取，扩展字段是可选且整包校验的。生产库如果已有独立动态发布，需要通过已有词库发布流程合并到其最新版本；本次不会自动覆盖动态发布或发布生产数据。

## 当前候选审计（2026-11-29）

- 基线：`../published-baseline.json`，v8，规范化摘要 `fd862eeac996ea3c0e990ed2bcbc161cc953ecaf0bb817289849601bd6c3b349`。该文件只含公共词库内容和迁移政策，不含用户记录。
- 全量1667词：1095条题库例句、572条保留既有航空例句；搭配覆盖133词、派生关系覆盖297词、词根／构词覆盖109词。全部覆盖与缺项见 `coverage.json`。
- v9 摘要：`76bb6fe077f9ec33f2f7bb9fbecc9e34dccaeea797e5cd7370520b4a64310164`。后台既有编辑、原频次和元数据全部保留；当前题库扫描统计保存在构建审计，未回写旧频次。
- 生成和回归检查验证去除新增 `learningContent` 并还原版本号后与 v8 完全相同。真实测试库导入计划：baseVersion=8、audioPaths=3263、missingAudio=[]。发布必须等待对应新测试 API 部署，以候选摘要和基线版本锁定，不自动发布生产环境。

WordNet 来源与可复核提取：

- 数据：[Princeton WordNet 3.0](https://wordnetcode.princeton.edu/3.0/WNdb-3.0.tar.gz)
- 关系说明：[WordNet browser manual](https://wordnet.princeton.edu/documentation/wnb1wn)
- 本目录保留 `WordNet-3.0-LICENSE.txt`，`derivations.json` 保存输入字典 SHA-256 与精确 synset 关系。
- 下载并解压字典后，运行 `python3 tools/extract-vocabulary-derivations.py /path/to/dict`；不需要在 App 中安装或联网查询 WordNet。

构词参考：[Cambridge English Grammar Today](https://dictionary.cambridge.org/grammar/british-grammar/prefixes)、Cambridge Dictionary 各词条及少量 Wiktionary 词条；逐条地址保存在 `roots.json`。中文说明是依据构词含义与现有航空词条写出的简短说明，不复制字典长段释义。
